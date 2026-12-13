"""
Coding Interview API router (Module 8 Upgrade).
Dedicated endpoints for coding round lifecycle, draft persistence,
sandboxed test execution, and idempotent Done & Submit.
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.candidate import Candidate
from app.models.platform import CodingSubmission
from app.services.code_execution import (
    check_execution_rate_limit,
    run_custom_code,
    run_test_suite,
)
from app.services.coding_integration import (
    get_active_coding_state,
    get_coding_submissions_for_candidate,
    is_coding_enabled_for_candidate,
    save_code_draft,
    start_or_resume_coding_round,
    submit_coding_solution,
)
from app.services.coding_questions import (
    CODING_PROBLEMS,
    LANGUAGE_METADATA,
    SUPPORTED_LANGUAGES,
    get_problem,
    public_problem_view,
)

router = APIRouter(prefix="/api/coding", tags=["coding"])


async def _resolve_candidate(
    db: AsyncSession,
    candidate_id: Optional[int] = None,
    secure_token: Optional[str] = None,
) -> Candidate:
    if candidate_id is not None:
        res = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
        cand = res.scalar_one_or_none()
    elif secure_token:
        res = await db.execute(select(Candidate).where(Candidate.secure_token == secure_token))
        cand = res.scalar_one_or_none()
    else:
        raise HTTPException(status_code=400, detail="Either candidate_id or secure_token is required.")
    if not cand:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return cand


class CodingStartRequest(BaseModel):
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None
    problem_id: Optional[str] = None
    question_order: Optional[int] = None


class CodeDraftRequest(BaseModel):
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None
    problem_id: str
    language: str
    source_code: str


class CodeRunRequest(BaseModel):
    problem_id: str
    language: str
    source_code: str
    stdin: Optional[str] = ""
    custom_input_mode: bool = False
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None


class CodeSubmitRequest(BaseModel):
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None
    session_id: Optional[int] = None
    problem_id: str
    language: str
    source_code: str
    idempotency_key: Optional[str] = None


@router.get("/problems")
async def list_coding_problems(category: Optional[str] = Query(default=None)):
    items = CODING_PROBLEMS
    if category:
        cl = category.strip().lower()
        items = [p for p in items if cl in p["category"].lower()]
    return {
        "enabled": bool(getattr(settings, "ENABLE_CODING_INTERVIEW", True)),
        "supported_languages": SUPPORTED_LANGUAGES,
        "language_metadata": LANGUAGE_METADATA,
        "problems": [public_problem_view(p) for p in items],
    }


@router.post("/start")
async def start_coding_round(payload: CodingStartRequest, db: AsyncSession = Depends(get_db)):
    if not getattr(settings, "ENABLE_CODING_INTERVIEW", True):
        raise HTTPException(status_code=403, detail="Coding interview feature is disabled.")
    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )
    if not is_coding_enabled_for_candidate(candidate):
        return {
            "active": False,
            "coding_required": False,
            "message": "Coding round is not required for this non-coding role.",
        }
    return await start_or_resume_coding_round(
        db=db,
        candidate=candidate,
        question_order=payload.question_order,
        problem_id=payload.problem_id,
    )


@router.get("/state")
async def get_coding_state(
    candidate_id: Optional[int] = Query(default=None),
    secure_token: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    candidate = await _resolve_candidate(db, candidate_id=candidate_id, secure_token=secure_token)
    active = await get_active_coding_state(db, candidate)
    submissions = await get_coding_submissions_for_candidate(db, candidate.id)
    return {
        "enabled": is_coding_enabled_for_candidate(candidate),
        "active_round": active,
        "submissions": submissions,
    }


@router.post("/draft")
async def save_draft(payload: CodeDraftRequest, db: AsyncSession = Depends(get_db)):
    lang = payload.language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{lang}'.")
    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )
    return await save_code_draft(
        db=db,
        candidate_id=candidate.id,
        problem_id=payload.problem_id,
        language=lang,
        source_code=payload.source_code,
    )


@router.post("/run")
async def run_code(
    payload: CodeRunRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    lang = payload.language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{lang}'.")
    problem = get_problem(payload.problem_id)
    if not problem:
        raise HTTPException(status_code=404, detail="Coding problem not found.")
    if not payload.source_code or not payload.source_code.strip():
        raise HTTPException(status_code=400, detail="Source code cannot be empty.")

    # Resolve candidate if provided to enforce lock & per-candidate rate limiting
    rate_key = f"ip:{request.client.host if request.client else 'unknown'}"
    if payload.candidate_id is not None or payload.secure_token:
        cand = await _resolve_candidate(
            db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
        )
        rate_key = f"cand:{cand.id}"
        lock_res = await db.execute(
            select(CodingSubmission)
            .where(
                CodingSubmission.candidate_id == cand.id,
                CodingSubmission.problem_id == payload.problem_id,
                CodingSubmission.locked.is_(True),
            )
            .order_by(desc(CodingSubmission.id))
        )
        if lock_res.scalars().first():
            raise HTTPException(
                status_code=409,
                detail="This coding round has already been submitted and locked.",
            )

    rate_err = check_execution_rate_limit(rate_key)
    if rate_err:
        raise HTTPException(status_code=429, detail=rate_err)

    if payload.custom_input_mode or (payload.stdin is not None and payload.stdin != ""):
        return await run_custom_code(
            problem=problem,
            language=lang,
            source_code=payload.source_code,
            custom_stdin=payload.stdin or "",
        )

    return await run_test_suite(
        problem=problem,
        language=lang,
        source_code=payload.source_code,
        include_hidden=False,
    )


@router.post("/submit")
async def submit_code(payload: CodeSubmitRequest, db: AsyncSession = Depends(get_db)):
    lang = payload.language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{lang}'.")

    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )
    try:
        return await submit_coding_solution(
            db=db,
            candidate=candidate,
            problem_id=payload.problem_id,
            language=lang,
            source_code=payload.source_code,
            session_id=payload.session_id,
            idempotency_key=payload.idempotency_key,
        )
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve)) from ve
    except KeyError as ke:
        raise HTTPException(status_code=404, detail=str(ke)) from ke

"""
Coding Interview API router (Module 8).
"""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.platform import CodingSubmission
from app.services.coding_engine import (
    CODING_PROBLEMS,
    SUPPORTED_LANGUAGES,
    evaluate_coding_solution,
    execute_in_remote_sandbox,
    get_problem,
)

router = APIRouter(prefix="/api/coding", tags=["coding"])


class CodeRunRequest(BaseModel):
    problem_id: str
    language: str
    source_code: str
    stdin: Optional[str] = ""


class CodeSubmitRequest(BaseModel):
    candidate_id: int
    session_id: Optional[int] = None
    problem_id: str
    language: str
    source_code: str


@router.get("/problems")
async def list_coding_problems(category: Optional[str] = Query(default=None)):
    items = CODING_PROBLEMS
    if category:
        cl = category.strip().lower()
        items = [p for p in items if cl in p["category"].lower()]
    return {"supported_languages": SUPPORTED_LANGUAGES, "problems": items}


@router.post("/run")
async def run_code(payload: CodeRunRequest):
    lang = payload.language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{lang}'.")
    problem = get_problem(payload.problem_id)
    if not problem:
        raise HTTPException(status_code=404, detail="Coding problem not found.")

    sandbox_res = await execute_in_remote_sandbox(lang, payload.source_code, payload.stdin or "")
    if sandbox_res is None:
        eval_res = await evaluate_coding_solution(problem, lang, payload.source_code)
        return {
            "sandbox_configured": False,
            "execution_mode": "ai_static_review",
            "message": "External sandbox runner (CODE_RUNNER_URL) is not configured; returning static trace & complexity feedback.",
            **eval_res,
        }
    return {"sandbox_configured": True, "execution_mode": "remote_sandbox", **sandbox_res}


@router.post("/submit")
async def submit_code(payload: CodeSubmitRequest, db: AsyncSession = Depends(get_db)):
    lang = payload.language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{lang}'.")
    problem = get_problem(payload.problem_id)
    if not problem:
        raise HTTPException(status_code=404, detail="Coding problem not found.")

    eval_res = await evaluate_coding_solution(problem, lang, payload.source_code)
    submission = CodingSubmission(
        candidate_id=payload.candidate_id,
        session_id=payload.session_id,
        problem_id=problem["id"],
        problem_title=problem["title"],
        language=lang,
        source_code=payload.source_code,
        stdout=eval_res.get("stdout", ""),
        stderr=eval_res.get("stderr", ""),
        passed_cases=int(eval_res.get("passed_cases", 0)),
        total_cases=int(eval_res.get("total_cases", 0)),
        time_complexity=str(eval_res.get("time_complexity", "")),
        space_complexity=str(eval_res.get("space_complexity", "")),
        score=float(eval_res.get("score", 0)),
        ai_feedback=str(eval_res.get("feedback", "")),
    )
    db.add(submission)
    await db.commit()
    await db.refresh(submission)
    return {"submission_id": submission.id, **eval_res}

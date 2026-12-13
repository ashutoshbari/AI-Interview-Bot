"""
CodingInterviewIntegration & CodingSubmissionService (Module 8 Upgrade).
Manages lifecycle state, draft persistence on refresh, idempotent Done & Submit,
and transaction-safe synchronization with the active Interview session without
resetting conversation history.
"""

import datetime
import json
import logging
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.candidate import Candidate
from app.models.interview import Interview
from app.models.platform import CodingSubmission, InterviewSession
from app.services.code_evaluation import evaluate_coding_submission
from app.services.code_execution import run_test_suite
from app.services.coding_questions import (
    CODING_PROBLEMS,
    LANGUAGE_METADATA,
    SUPPORTED_LANGUAGES,
    get_problem,
    public_problem_view,
    select_problem_for_candidate,
    suggest_default_language,
)
from app.services.job_positions import find_position_by_title_or_slug

logger = logging.getLogger(__name__)


def _now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def is_coding_enabled_for_candidate(candidate: Any) -> bool:
    """Return True if global coding feature flag is enabled and candidate role involves coding."""
    if not getattr(settings, "ENABLE_CODING_INTERVIEW", True):
        return False
    pos = getattr(candidate, "position", None) or "Software Engineer"
    pos_meta = find_position_by_title_or_slug(pos)
    return bool(pos_meta.get("is_coding_role", True))


def serialize_coding_submission(row: CodingSubmission) -> Dict[str, Any]:
    """Serialize a CodingSubmission ORM row into a clean dictionary."""
    test_results = []
    if row.test_results_json:
        try:
            test_results = json.loads(row.test_results_json)
        except Exception:
            test_results = []

    ai_eval = {}
    if row.ai_evaluation_json:
        try:
            ai_eval = json.loads(row.ai_evaluation_json)
        except Exception:
            ai_eval = {}

    return {
        "submission_id": row.id,
        "candidate_id": row.candidate_id,
        "session_id": row.session_id,
        "interview_question_order": row.interview_question_order,
        "problem_id": row.problem_id,
        "problem_title": row.problem_title,
        "problem_statement": row.problem_statement,
        "language": row.language,
        "source_code": row.source_code,
        "stdout": row.stdout or "",
        "stderr": row.stderr or "",
        "compile_error": row.compile_error or "",
        "test_results": test_results,
        "passed_cases": row.passed_cases or 0,
        "total_cases": row.total_cases or 0,
        "execution_time_ms": row.execution_time_ms,
        "memory_used_kb": row.memory_used_kb,
        "time_complexity": row.time_complexity or "",
        "space_complexity": row.space_complexity or "",
        "score": row.score,
        "feedback": row.ai_feedback or "",
        "ai_evaluation": ai_eval,
        "status": row.status,
        "locked": bool(row.locked),
        "submitted_at": row.submitted_at.isoformat() if row.submitted_at else None,
        "draft_updated_at": row.draft_updated_at.isoformat() if row.draft_updated_at else None,
    }


async def get_coding_submissions_for_candidate(
    db: AsyncSession, candidate_id: int
) -> List[Dict[str, Any]]:
    res = await db.execute(
        select(CodingSubmission)
        .where(CodingSubmission.candidate_id == candidate_id)
        .order_by(CodingSubmission.id.asc())
    )
    rows = res.scalars().all()
    return [serialize_coding_submission(r) for r in rows]


async def get_active_coding_state(
    db: AsyncSession, candidate: Candidate
) -> Optional[Dict[str, Any]]:
    """
    Return active coding round state for bootstrap / refresh recovery if the candidate
    currently has an IN_PROGRESS coding round.
    """
    if not is_coding_enabled_for_candidate(candidate):
        return None

    res = await db.execute(
        select(CodingSubmission)
        .where(CodingSubmission.candidate_id == candidate.id)
        .order_by(desc(CodingSubmission.id))
    )
    latest = res.scalars().first()
    if latest and latest.status == "IN_PROGRESS" and not latest.locked:
        problem = get_problem(latest.problem_id or "") or select_problem_for_candidate(candidate)
        return {
            "active": True,
            "submission_id": latest.id,
            "status": latest.status,
            "locked": False,
            "language": latest.language,
            "source_code": latest.source_code,
            "problem": public_problem_view(problem),
            "supported_languages": SUPPORTED_LANGUAGES,
            "language_metadata": LANGUAGE_METADATA,
        }
    return None


async def start_or_resume_coding_round(
    db: AsyncSession,
    candidate: Candidate,
    question_order: Optional[int] = None,
    problem_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Idempotently start or resume the coding round for a candidate.
    Preserves existing draft on refresh and returns submitted state if already locked.
    """
    res = await db.execute(
        select(CodingSubmission)
        .where(CodingSubmission.candidate_id == candidate.id)
        .order_by(desc(CodingSubmission.id))
    )
    existing = res.scalars().first()
    if existing:
        problem = get_problem(existing.problem_id or "") or select_problem_for_candidate(candidate)
        is_active = existing.status == "IN_PROGRESS" and not existing.locked
        return {
            "active": is_active,
            "already_submitted": bool(existing.locked),
            "submission_id": existing.id,
            "status": existing.status,
            "locked": bool(existing.locked),
            "language": existing.language,
            "source_code": existing.source_code,
            "problem": public_problem_view(problem),
            "supported_languages": SUPPORTED_LANGUAGES,
            "language_metadata": LANGUAGE_METADATA,
            "submission": serialize_coding_submission(existing) if existing.locked else None,
        }

    problem = (get_problem(problem_id) if problem_id else None) or select_problem_for_candidate(candidate)
    default_lang = suggest_default_language(candidate, problem)
    starter = (problem.get("starter_code") or {}).get(default_lang, "")

    # Attach active InterviewSession id if present
    sess_res = await db.execute(
        select(InterviewSession)
        .where(InterviewSession.candidate_id == candidate.id)
        .order_by(desc(InterviewSession.id))
    )
    sess = sess_res.scalars().first()

    draft = CodingSubmission(
        candidate_id=candidate.id,
        session_id=sess.id if sess else None,
        interview_question_order=question_order,
        problem_id=problem["id"],
        problem_title=problem["title"],
        problem_statement=problem["statement"],
        language=default_lang,
        source_code=starter,
        status="IN_PROGRESS",
        locked=False,
        draft_updated_at=_now_utc(),
    )
    db.add(draft)
    await db.commit()
    await db.refresh(draft)

    return {
        "active": True,
        "already_submitted": False,
        "submission_id": draft.id,
        "status": draft.status,
        "locked": False,
        "language": draft.language,
        "source_code": draft.source_code,
        "problem": public_problem_view(problem),
        "supported_languages": SUPPORTED_LANGUAGES,
        "language_metadata": LANGUAGE_METADATA,
        "submission": None,
    }


async def save_code_draft(
    db: AsyncSession,
    candidate_id: int,
    problem_id: str,
    language: str,
    source_code: str,
) -> Dict[str, Any]:
    """Persist candidate's live code draft so page refresh never loses work."""
    res = await db.execute(
        select(CodingSubmission)
        .where(
            CodingSubmission.candidate_id == candidate_id,
            CodingSubmission.problem_id == problem_id,
        )
        .order_by(desc(CodingSubmission.id))
    )
    row = res.scalars().first()

    if row and row.locked:
        return {"saved": False, "locked": True, "submission_id": row.id, "status": row.status}

    if not row:
        problem = get_problem(problem_id) or CODING_PROBLEMS[0]
        row = CodingSubmission(
            candidate_id=candidate_id,
            problem_id=problem["id"],
            problem_title=problem["title"],
            problem_statement=problem["statement"],
            language=language,
            source_code=source_code,
            status="IN_PROGRESS",
            locked=False,
            draft_updated_at=_now_utc(),
        )
        db.add(row)
    else:
        row.language = language
        row.source_code = source_code
        row.draft_updated_at = _now_utc()

    await db.commit()
    await db.refresh(row)
    return {"saved": True, "locked": False, "submission_id": row.id, "status": row.status}


async def submit_coding_solution(
    db: AsyncSession,
    candidate: Candidate,
    problem_id: str,
    language: str,
    source_code: str,
    session_id: Optional[int] = None,
    idempotency_key: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Idempotently finalize & lock a coding submission, execute all sample + hidden test cases,
    evaluate solution honestly, and synchronize with the active coding Interview record.
    """
    if not source_code or not source_code.strip():
        raise ValueError("Please write your coding solution before clicking Done & Submit.")

    problem = get_problem(problem_id)
    if not problem:
        raise KeyError(f"Coding problem '{problem_id}' not found.")

    # 1. Idempotency checks (prevent duplicate submissions on double-click)
    if idempotency_key:
        idem_res = await db.execute(
            select(CodingSubmission).where(
                CodingSubmission.candidate_id == candidate.id,
                CodingSubmission.idempotency_key == idempotency_key,
                CodingSubmission.locked.is_(True),
            )
        )
        idem_existing = idem_res.scalars().first()
        if idem_existing:
            data = serialize_coding_submission(idem_existing)
            return {
                "already_submitted": True,
                "message": "Your coding solution has been submitted successfully. Let's continue with the interview.",
                **data,
            }

    # Check if already locked for this candidate + problem
    lock_res = await db.execute(
        select(CodingSubmission)
        .where(
            CodingSubmission.candidate_id == candidate.id,
            CodingSubmission.problem_id == problem_id,
            CodingSubmission.locked.is_(True),
        )
        .order_by(desc(CodingSubmission.id))
    )
    already_locked = lock_res.scalars().first()
    if already_locked:
        data = serialize_coding_submission(already_locked)
        return {
            "already_submitted": True,
            "message": "Your coding solution has been submitted successfully. Let's continue with the interview.",
            **data,
        }

    # 2. Execute against all test cases (sample + hidden) in remote sandbox
    exec_result = await run_test_suite(
        problem=problem,
        language=language,
        source_code=source_code,
        include_hidden=True,
    )

    # 3. Rigorous AI + execution-grounded evaluation
    eval_result = await evaluate_coding_submission(
        problem=problem,
        language=language,
        source_code=source_code,
        exec_result=exec_result,
    )

    # 4. Find existing IN_PROGRESS draft or create new row
    draft_res = await db.execute(
        select(CodingSubmission)
        .where(
            CodingSubmission.candidate_id == candidate.id,
            CodingSubmission.problem_id == problem_id,
            CodingSubmission.locked.is_(False),
        )
        .order_by(desc(CodingSubmission.id))
    )
    submission = draft_res.scalars().first()

    now = _now_utc()
    if submission is None:
        submission = CodingSubmission(
            candidate_id=candidate.id,
            session_id=session_id,
            problem_id=problem["id"],
            problem_title=problem["title"],
            problem_statement=problem["statement"],
            language=language,
            source_code=source_code,
        )
        db.add(submission)

    submission.language = language
    submission.source_code = source_code
    submission.problem_title = problem["title"]
    submission.problem_statement = problem["statement"]
    if session_id is not None:
        submission.session_id = session_id
    submission.stdout = exec_result.get("stdout", "")
    submission.stderr = exec_result.get("stderr", "")
    submission.compile_error = exec_result.get("compile_error", "")
    submission.test_results_json = json.dumps(exec_result.get("test_results", []))
    submission.passed_cases = int(exec_result.get("passed_cases") or 0)
    submission.total_cases = int(exec_result.get("total_cases") or 0)
    submission.execution_time_ms = exec_result.get("execution_time_ms")
    submission.memory_used_kb = exec_result.get("memory_used_kb")
    submission.time_complexity = str(eval_result.get("time_complexity") or "")
    submission.space_complexity = str(eval_result.get("space_complexity") or "")
    submission.score = float(eval_result.get("score") or 0.0)
    submission.ai_feedback = str(eval_result.get("feedback") or "")
    submission.ai_evaluation_json = json.dumps(eval_result)
    submission.status = "EVALUATED"
    submission.locked = True
    submission.idempotency_key = idempotency_key
    submission.submitted_at = now

    # 5. Synchronize with active Interview row so conversation history & stage progression stay intact
    q_res = await db.execute(
        select(Interview)
        .where(Interview.candidate_id == candidate.id)
        .order_by(Interview.question_order)
    )
    q_rows = list(q_res.scalars().all())
    coding_row = next(
        (r for r in q_rows if r.stage == "coding" and not r.answer),
        None,
    )
    if coding_row is not None:
        score_10 = round(float(submission.score or 0.0) / 10.0, 1)
        status_note = (
            f"Compilation error"
            if submission.compile_error
            else f"{submission.passed_cases}/{submission.total_cases} test cases passed"
        )
        coding_row.answer = (
            f"[Coding Solution Submitted ({language.upper()} — {status_note}, Score: {submission.score}/100)]\n"
            f"```{language}\n{source_code[:3500]}\n```"
        )
        coding_row.technical_score = score_10
        coding_row.depth_score = score_10
        coding_row.clarity_score = 7.5 if not submission.compile_error else 4.0
        coding_row.communication_score = 7.5
        coding_row.feedback = submission.ai_feedback
        submission.interview_question_order = coding_row.question_order

    await db.commit()
    await db.refresh(submission)

    serialized = serialize_coding_submission(submission)
    return {
        "already_submitted": False,
        "message": "Your coding solution has been submitted successfully. Let's continue with the interview.",
        "sandbox_configured": bool(exec_result.get("sandbox_available")),
        "sandbox_available": bool(exec_result.get("sandbox_available")),
        "execution_mode": exec_result.get("execution_mode", "judge0_sandbox"),
        **serialized,
    }

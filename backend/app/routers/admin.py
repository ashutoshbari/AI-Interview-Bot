import datetime
import logging
import secrets
import time
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.candidate import Candidate
from app.schemas.candidate import CandidateListResponse
from app.services.email_service import email_manager
from app.utils.auth import create_access_token, require_admin, verify_password

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin", tags=["admin"])

# In-memory short-lived OTP store for admin login (email -> {code, expires_at, attempts})
_ADMIN_OTP_STORE: Dict[str, dict] = {}


class AdminLoginRequest(BaseModel):
    email: str
    password: Optional[str] = None


class AdminOTPRequest(BaseModel):
    email: str


class AdminOTPVerifyRequest(BaseModel):
    email: str
    otp_code: str


def _is_allowed_admin_email(email: str) -> bool:
    allowed = (settings.ADMIN_EMAIL or "ashutoshbariofficial@gmail.com").strip().lower()
    return email.strip().lower() == allowed


@router.post("/login")
async def admin_login(payload: AdminLoginRequest):
    """Authenticate administrator with configured password/hash and issue JWT."""
    if not _is_allowed_admin_email(payload.email):
        raise HTTPException(status_code=403, detail="Unauthorized administrator email.")

    stored_hash = (settings.ADMIN_PASSWORD_HASH or "").strip()
    plain_pass = (settings.ADMIN_PASSWORD or "").strip()
    configured = stored_hash or plain_pass

    if not configured:
        raise HTTPException(
            status_code=400,
            detail="Admin password login is not configured. Use Email OTP login instead.",
        )

    if not payload.password or not verify_password(payload.password, configured):
        raise HTTPException(status_code=401, detail="Invalid administrator credentials.")

    token = create_access_token({"sub": "admin", "email": payload.email.strip().lower(), "role": "admin"})
    return {
        "access_token": token,
        "token_type": "bearer",
        "email": payload.email.strip().lower(),
        "expires_in_hours": settings.JWT_EXPIRY_HOURS,
    }


@router.post("/request-otp")
async def request_admin_otp(payload: AdminOTPRequest):
    """Send a 6-digit login OTP to the authorized administrator email."""
    if not _is_allowed_admin_email(payload.email):
        raise HTTPException(status_code=403, detail="Unauthorized administrator email.")

    email = payload.email.strip().lower()
    now = time.time()
    existing = _ADMIN_OTP_STORE.get(email)
    if existing and now < existing.get("cooldown_until", 0):
        wait_sec = int(existing["cooldown_until"] - now) + 1
        raise HTTPException(status_code=429, detail=f"Please wait {wait_sec}s before requesting another OTP.")

    code = f"{secrets.randbelow(1000000):06d}"
    ok, detail = email_manager.send_otp_email(email=email, name="ASHVANCE TECH Admin", otp_code=code)
    if not ok:
        raise HTTPException(status_code=502, detail=f"Unable to deliver admin OTP email: {detail}")

    _ADMIN_OTP_STORE[email] = {
        "code": code,
        "expires_at": now + (settings.OTP_EXPIRY_MINUTES * 60),
        "cooldown_until": now + 30,
        "attempts": 0,
    }
    return {"success": True, "message": "Administrator verification code sent to your email."}


@router.post("/verify-otp")
async def verify_admin_otp(payload: AdminOTPVerifyRequest):
    """Verify admin email OTP and issue an administrator JWT."""
    if not _is_allowed_admin_email(payload.email):
        raise HTTPException(status_code=403, detail="Unauthorized administrator email.")

    email = payload.email.strip().lower()
    record = _ADMIN_OTP_STORE.get(email)
    now = time.time()
    if not record or now > record["expires_at"]:
        _ADMIN_OTP_STORE.pop(email, None)
        raise HTTPException(status_code=400, detail="Verification code expired or not requested.")

    if record["attempts"] >= 5:
        _ADMIN_OTP_STORE.pop(email, None)
        raise HTTPException(status_code=429, detail="Too many failed attempts. Please request a new code.")

    if not secrets.compare_digest(payload.otp_code.strip(), record["code"]):
        record["attempts"] += 1
        raise HTTPException(status_code=400, detail="Invalid verification code.")

    _ADMIN_OTP_STORE.pop(email, None)
    token = create_access_token({"sub": "admin", "email": email, "role": "admin"})
    return {
        "access_token": token,
        "token_type": "bearer",
        "email": email,
        "expires_in_hours": settings.JWT_EXPIRY_HOURS,
    }


@router.get("/candidates", response_model=list[CandidateListResponse])
async def list_all_candidates(
    skip: int = 0,
    limit: int = 100,
    q: Optional[str] = None,
    position: Optional[str] = None,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Admin endpoint: search, filter, and list registered candidates (RBAC protected)."""
    stmt = select(Candidate).order_by(desc(Candidate.created_at))
    if position:
        stmt = stmt.where(Candidate.position.ilike(f"%{position.strip()}%"))
    if status:
        stmt = stmt.where(Candidate.status == status.strip().upper())
    if q:
        ql = f"%{q.strip()}%"
        stmt = stmt.where(
            (Candidate.name.ilike(ql)) | (Candidate.email.ilike(ql)) | (Candidate.mobile.ilike(ql))
        )
    result = await db.execute(stmt.offset(skip).limit(limit))
    return result.scalars().all()


@router.get("/analytics")
async def get_admin_analytics(
    db: AsyncSession = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Aggregate KPIs, position distribution, and completion stats for Admin Dashboard."""
    res = await db.execute(select(Candidate))
    all_cands = res.scalars().all()

    total = len(all_cands)
    verified = sum(1 for c in all_cands if c.is_verified)
    completed = sum(1 for c in all_cands if c.status == "COMPLETED")
    in_progress = sum(1 for c in all_cands if c.status == "IN_PROGRESS")
    failed = sum(1 for c in all_cands if c.status in ("FAILED", "PAUSED_PROCTORING"))
    scored = [float(c.total_score) for c in all_cands if c.total_score is not None]
    avg_score = round(sum(scored) / len(scored), 1) if scored else 0.0

    by_position: Dict[str, Dict[str, float]] = {}
    for c in all_cands:
        pos = c.position or "Software Engineer"
        entry = by_position.setdefault(pos, {"count": 0, "score_sum": 0.0, "scored_count": 0})
        entry["count"] += 1
        if c.total_score is not None:
            entry["score_sum"] += float(c.total_score)
            entry["scored_count"] += 1

    position_stats = [
        {
            "position": pos,
            "count": int(v["count"]),
            "avg_score": round(v["score_sum"] / v["scored_count"], 1) if v["scored_count"] else None,
        }
        for pos, v in sorted(by_position.items(), key=lambda item: item[1]["count"], reverse=True)
    ]

    return {
        "total_candidates": total,
        "verified_candidates": verified,
        "completed_interviews": completed,
        "in_progress_interviews": in_progress,
        "failed_interviews": failed,
        "average_score": avg_score,
        "completion_rate": round((completed / total) * 100, 1) if total else 0.0,
        "position_distribution": position_stats,
    }


@router.get("/candidates/{candidate_id}/detail")
async def get_candidate_admin_detail(
    candidate_id: int,
    db: AsyncSession = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Full authorized view of candidate profile, JD analysis, transcript, proctoring, and recordings."""
    import json
    from app.models.interview import Interview
    from app.models.platform import JobDescription, ProctoringEvent, RecordingMetadata, ResumeExtraction
    from app.services.coding_integration import get_coding_submissions_for_candidate

    res = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    cand = res.scalar_one_or_none()
    if not cand:
        raise HTTPException(status_code=404, detail="Candidate not found")

    q_res = await db.execute(select(Interview).where(Interview.candidate_id == candidate_id).order_by(Interview.question_order))
    transcript = [
        {
            "order": r.question_order,
            "type": r.question_type,
            "question": r.question,
            "answer": r.answer,
            "technical_score": r.technical_score,
            "communication_score": r.communication_score,
            "feedback": r.feedback,
        }
        for r in q_res.scalars().all()
    ]

    ext_res = await db.execute(select(ResumeExtraction).where(ResumeExtraction.candidate_id == candidate_id).order_by(ResumeExtraction.id.desc()))
    ext = ext_res.scalars().first()

    jd_res = await db.execute(select(JobDescription).where(JobDescription.candidate_id == candidate_id).order_by(JobDescription.id.desc()))
    jd = jd_res.scalars().first()

    proc_res = await db.execute(select(ProctoringEvent).where(ProctoringEvent.candidate_id == candidate_id).order_by(ProctoringEvent.created_at))
    proctoring = [
        {"type": p.event_type, "severity": p.severity, "details": p.details, "warning_number": p.warning_number}
        for p in proc_res.scalars().all()
    ]

    rec_res = await db.execute(select(RecordingMetadata).where(RecordingMetadata.candidate_id == candidate_id))
    recordings = [
        {"id": r.id, "storage_key": r.storage_key, "duration_seconds": r.duration_seconds, "deletion_requested": r.deletion_requested}
        for r in rec_res.scalars().all()
    ]
    coding_subs = await get_coding_submissions_for_candidate(db, candidate_id)

    return {
        "candidate": {
            "id": cand.id,
            "name": cand.name,
            "email": cand.email,
            "mobile": cand.mobile,
            "position": cand.position,
            "experience_level": cand.experience_level,
            "status": cand.status,
            "total_score": cand.total_score,
            "jd_match_score": cand.jd_match_score,
            "deletion_requested": cand.deletion_requested,
            "secure_token": cand.secure_token,
        },
        "resume_extraction": json.loads(ext.structured_json) if (ext and ext.structured_json) else None,
        "jd_analysis": json.loads(jd.extracted_json) if (jd and jd.extracted_json) else None,
        "transcript": transcript,
        "coding_submissions": coding_subs,
        "proctoring_events": proctoring,
        "recordings": recordings,
    }


@router.post("/mark-failed/{candidate_id}")
async def mark_as_failed(
    candidate_id: int,
    db: AsyncSession = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Manually mark an abandoned interview as FAILED (RBAC protected)."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    candidate.status = "FAILED"
    candidate.interview_end_time = datetime.datetime.now(datetime.timezone.utc)
    await db.commit()
    return {"status": "success", "candidate_id": candidate_id, "new_status": "FAILED"}

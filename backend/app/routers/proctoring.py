"""
Transparent Camera, Microphone, Consent & Proctoring Router (Module 13).
Records explicit candidate consent, logs proctoring events with grace-period &
3-warning policy, tracks private recording metadata, and handles deletion requests.
"""

import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.candidate import Candidate
from app.models.platform import ConsentRecord, ProctoringEvent, RecordingMetadata

router = APIRouter(prefix="/api/proctoring", tags=["proctoring"])

MAX_CONFIRMED_WARNINGS = 3


class ConsentRequest(BaseModel):
    candidate_id: int
    camera_consented: bool
    mic_consented: bool
    recording_consented: bool = False
    accessibility_mode: bool = False
    disclosure_version: str = "v1.0"


class ProctoringEventRequest(BaseModel):
    candidate_id: int
    event_type: str  # multiple_faces | camera_disabled | mic_disabled | tab_switch | copy_paste
    severity: str = "warning"  # info | warning | confirmed_violation
    details: Optional[str] = None


class RecordingRegisterRequest(BaseModel):
    candidate_id: int
    storage_key: str
    mime_type: str = "video/webm"
    duration_seconds: int = 0
    retention_days: int = 30


@router.get("/disclosure")
async def get_proctoring_disclosure():
    """Return transparent pre-interview camera, microphone, and recording disclosure."""
    return {
        "version": "v1.0",
        "camera_usage": "Used for live interview presence verification and on-device multi-person detection.",
        "microphone_usage": "Used for real-time speech transcription during your AI interview.",
        "recording_policy": "Video/audio is recorded ONLY if you explicitly opt in below.",
        "storage_and_access": "Recordings are stored privately with encryption and accessible only to authorized ASHVANCE TECH administrators.",
        "retention_days": 30,
        "deletion_policy": "You may request immediate deletion at any time from your report page or by contacting ashutoshbariofficial@gmail.com.",
        "no_facial_recognition": "ASHVANCE TECH does not perform facial recognition, identity matching, or emotion-based scoring.",
        "warning_policy": "Up to 3 confirmed multi-person warnings are allowed with a short grace period before the session pauses and submits automatically.",
    }


@router.post("/consent")
async def record_consent(payload: ConsentRequest, request: Request, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Candidate).where(Candidate.id == payload.candidate_id))
    candidate = res.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    if not payload.mic_consented:
        raise HTTPException(status_code=400, detail="Microphone permission is required for voice interviews.")

    if not payload.camera_consented and not payload.accessibility_mode:
        raise HTTPException(
            status_code=400,
            detail="Camera consent is required unless using Accessibility / Voice-Only accommodation mode.",
        )

    client_ip = request.client.host if request.client else None
    consent = ConsentRecord(
        candidate_id=payload.candidate_id,
        camera_consented=payload.camera_consented,
        mic_consented=payload.mic_consented,
        recording_consented=payload.recording_consented,
        disclosure_version=payload.disclosure_version,
        ip_address=client_ip,
    )
    db.add(consent)
    await db.commit()
    return {"status": "recorded", "candidate_id": payload.candidate_id, "accessibility_mode": payload.accessibility_mode}


@router.post("/event")
async def log_proctoring_event(payload: ProctoringEventRequest, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Candidate).where(Candidate.id == payload.candidate_id))
    candidate = res.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    existing_res = await db.execute(
        select(ProctoringEvent).where(
            ProctoringEvent.candidate_id == payload.candidate_id,
            ProctoringEvent.severity == "confirmed_violation",
        )
    )
    confirmed_count = len(existing_res.scalars().all())
    next_warning_num = confirmed_count + (1 if payload.severity == "confirmed_violation" else 0)

    ev = ProctoringEvent(
        candidate_id=payload.candidate_id,
        event_type=payload.event_type,
        severity=payload.severity,
        details=payload.details,
        warning_number=next_warning_num,
    )
    db.add(ev)

    should_pause_submit = payload.severity == "confirmed_violation" and next_warning_num >= MAX_CONFIRMED_WARNINGS
    if should_pause_submit and candidate.status not in ("COMPLETED", "FAILED"):
        candidate.status = "PAUSED_PROCTORING"
        candidate.interview_end_time = datetime.datetime.now(datetime.timezone.utc)

    await db.commit()
    return {
        "logged": True,
        "confirmed_warnings": next_warning_num,
        "max_warnings": MAX_CONFIRMED_WARNINGS,
        "auto_pause_triggered": should_pause_submit,
    }


@router.post("/recording")
async def register_recording_metadata(payload: RecordingRegisterRequest, db: AsyncSession = Depends(get_db)):
    consent_res = await db.execute(
        select(ConsentRecord)
        .where(ConsentRecord.candidate_id == payload.candidate_id)
        .order_by(ConsentRecord.id.desc())
    )
    consent = consent_res.scalars().first()
    if not consent or not consent.recording_consented:
        raise HTTPException(status_code=403, detail="Explicit recording consent has not been granted.")

    retention_until = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=payload.retention_days)
    rec = RecordingMetadata(
        candidate_id=payload.candidate_id,
        storage_key=payload.storage_key,
        mime_type=payload.mime_type,
        duration_seconds=payload.duration_seconds,
        encryption_alg="AES-256-GCM",
        retention_until=retention_until,
    )
    db.add(rec)
    await db.commit()
    return {"status": "saved", "recording_id": rec.id, "retention_until": retention_until.isoformat()}


@router.post("/request-deletion/{candidate_id}")
async def request_data_deletion(candidate_id: int, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = res.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    candidate.deletion_requested = True
    rec_res = await db.execute(select(RecordingMetadata).where(RecordingMetadata.candidate_id == candidate_id))
    for r in rec_res.scalars().all():
        r.deletion_requested = True

    await db.commit()
    return {"status": "deletion_requested", "candidate_id": candidate_id}

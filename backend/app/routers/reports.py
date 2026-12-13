import json
import logging
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
import io

from app.database import get_db
from app.models.candidate import Candidate
from app.models.interview import Interview
from app.services.coding_integration import get_coding_submissions_for_candidate
from app.services.report_gen import generate_final_report
from app.services.email_service import email_manager
from app.utils.pdf_export import generate_pdf_report

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/{candidate_id}")
async def get_report(
    candidate_id: int, 
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    """Get (or generate) the final report for a candidate."""
    cand_result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = cand_result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    # Fetch all interview records & coding submissions
    q_result = await db.execute(
        select(Interview)
        .where(Interview.candidate_id == candidate_id)
        .order_by(Interview.question_order)
    )
    records = q_result.scalars().all()
    coding_subs = [
        c for c in await get_coding_submissions_for_candidate(db, candidate_id)
        if c.get("locked")
    ]

    answered = [r for r in records if r.answer]

    if not answered and not coding_subs:
        raise HTTPException(
            status_code=409,
            detail="No answers were submitted; an interview scorecard cannot be generated.",
        )

    # Return cached report only after confirming it includes any submitted coding rounds.
    if candidate.report_json:
        try:
            cached = json.loads(candidate.report_json)
            if not coding_subs or cached.get("coding_evaluations"):
                return cached
        except (json.JSONDecodeError, TypeError):
            logger.warning("Ignoring invalid cached report for candidate %s", candidate_id)

    records_dicts = [
        {
            "question_order": r.question_order,
            "question_type": r.question_type,
            "question": r.question,
            "answer": r.answer,
            "technical_score": r.technical_score,
            "clarity_score": r.clarity_score,
            "depth_score": r.depth_score,
            "communication_score": r.communication_score,
            "feedback": r.feedback,
        }
        for r in records
    ]

    report = await generate_final_report(
        candidate_name=candidate.name,
        position=candidate.position or "Software Engineer",
        interview_records=records_dicts,
        coding_submissions=coding_subs,
    )

    # Compute aggregate score and save
    import datetime
    overall = report.get("overall_score", 75)
    candidate.total_score = float(overall)
    candidate.status = "COMPLETED"
    candidate.interview_end_time = datetime.datetime.now(datetime.timezone.utc)
    candidate.report_json = json.dumps(report)

    # Generate PDF bytes for attachment
    pdf_bytes = generate_pdf_report(
        candidate_name=candidate.name,
        position=candidate.position or "Software Engineer",
        report=report,
        records=records_dicts,
    )

    # Automated Email: Completion Feedback + Admin Notification (Strict 1-time delivery)
    if not getattr(candidate, "completion_email_sent", False):
        candidate.completion_email_sent = True
        candidate.completion_email_sent_at = datetime.datetime.now(datetime.timezone.utc)
        if candidate.email:
            background_tasks.add_task(
                email_manager.send_completion_email,
                email=candidate.email,
                name=candidate.name,
                position=candidate.position or "Software Engineer",
                report=report,
                pdf_bytes=pdf_bytes,
            )
        from app.config import settings as _settings
        report_link = (
            f"{_settings.FRONTEND_URL.rstrip('/')}/report/{candidate.secure_token}"
            if candidate.secure_token
            else f"{_settings.FRONTEND_URL.rstrip('/')}/dashboard"
        )
        background_tasks.add_task(
            email_manager.send_admin_completion_notification,
            candidate_name=candidate.name,
            candidate_email=candidate.email,
            position=candidate.position or "Software Engineer",
            experience=getattr(candidate, "experience_level", None) or "Not specified",
            overall_score=float(overall),
            status="COMPLETED",
            jd_match_score=None,
            report_url=report_link,
            pdf_bytes=pdf_bytes,
        )

    await db.commit()
    return report


@router.get("/{candidate_id}/pdf")
async def download_pdf_report(candidate_id: int, db: AsyncSession = Depends(get_db)):
    """Download the executive interview report as a PDF file."""
    cand_result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = cand_result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    q_result = await db.execute(
        select(Interview)
        .where(Interview.candidate_id == candidate_id)
        .order_by(Interview.question_order)
    )
    records = q_result.scalars().all()
    coding_subs = [
        c for c in await get_coding_submissions_for_candidate(db, candidate_id)
        if c.get("locked")
    ]
    if not any(r.answer for r in records) and not coding_subs:
        raise HTTPException(
            status_code=409,
            detail="No answers were submitted; an interview PDF cannot be generated.",
        )

    report = None
    if candidate.report_json:
        try:
            parsed_cached = json.loads(candidate.report_json)
            if not coding_subs or parsed_cached.get("coding_evaluations"):
                report = parsed_cached
        except (json.JSONDecodeError, TypeError):
            report = None

    records_dicts = [
        {
            "question_order": r.question_order,
            "question_type": r.question_type,
            "question": r.question,
            "answer": r.answer,
            "technical_score": r.technical_score,
            "clarity_score": r.clarity_score,
            "depth_score": r.depth_score,
            "communication_score": r.communication_score,
            "feedback": r.feedback,
        }
        for r in records
    ]

    if not report:
        report = await generate_final_report(
            candidate_name=candidate.name,
            position=candidate.position or "Software Engineer",
            interview_records=records_dicts,
            coding_submissions=coding_subs,
        )

        candidate.report_json = json.dumps(report)
        candidate.status = "COMPLETED"
        await db.commit()

    pdf_bytes = generate_pdf_report(
        candidate_name=candidate.name,
        position=candidate.position or "Software Engineer",
        report=report,
        records=records_dicts,
    )

    clean_name = candidate.name.replace(" ", "_")
    filename = f"ASHVANCE_TECH_Interview_Report_{clean_name}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-cache"
        },
    )


# ── Secure Token Endpoints for Public Reports ─────────────────────────────────

@router.get("/token/{token}")
async def get_report_by_token(
    token: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    """Retrieve or synthesize report by secure token without exposing candidate ID."""
    cand_result = await db.execute(select(Candidate).where(Candidate.secure_token == token))
    candidate = cand_result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Assessment report not found for this link.")

    return await get_report(candidate.id, background_tasks, db)


@router.get("/token/{token}/pdf")
async def download_pdf_by_token(token: str, db: AsyncSession = Depends(get_db)):
    """Download report PDF via secure public link token."""
    cand_result = await db.execute(select(Candidate).where(Candidate.secure_token == token))
    candidate = cand_result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Assessment report not found for this link.")

    return await download_pdf_report(candidate.id, db)

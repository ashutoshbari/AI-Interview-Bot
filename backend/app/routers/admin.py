import logging
import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc

from app.database import get_db
from app.models.candidate import Candidate
from app.schemas.candidate import CandidateListResponse

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/candidates", response_model=list[CandidateListResponse])
async def list_all_candidates(
    skip: int = 0,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
):
    """Admin endpoint: list all registered candidates with their scores."""
    result = await db.execute(
        select(Candidate)
        .order_by(desc(Candidate.created_at))
        .offset(skip)
        .limit(limit)
    )
    return result.scalars().all()


@router.post("/mark-failed/{candidate_id}")
async def mark_as_failed(
    candidate_id: int,
    db: AsyncSession = Depends(get_db)
):
    """Manually mark an abandoned interview as FAILED without sending non-approved emails."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    candidate.status = "FAILED"
    candidate.interview_end_time = datetime.datetime.now(datetime.timezone.utc)
    await db.commit()
    return {"status": "success", "candidate_id": candidate_id, "new_status": "FAILED"}

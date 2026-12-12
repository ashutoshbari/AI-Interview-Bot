"""
Job Positions API router (Module 5).
Supports searchable autocomplete, category filtering, syllabus lookup,
and admin creation of new positions without code changes.
"""

import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.platform import JobPosition
from app.services.job_positions import (
    DEFAULT_CODING_WEIGHTS,
    DEFAULT_NON_CODING_WEIGHTS,
    get_builtin_positions,
)
from app.utils.auth import require_admin

router = APIRouter(prefix="/api/positions", tags=["positions"])


class CreatePositionRequest(BaseModel):
    title: str
    category: str
    description: Optional[str] = None
    is_coding_role: bool = True
    syllabus: List[str] = []


@router.get("")
async def list_positions(
    q: Optional[str] = Query(default=None, description="Autocomplete search query"),
    category: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Return merged built-in + admin-created job positions with optional search/filter."""
    builtin = get_builtin_positions()
    by_slug = {p["slug"]: p for p in builtin}

    res = await db.execute(select(JobPosition).where(JobPosition.is_active == True))
    for row in res.scalars().all():
        by_slug[row.slug] = {
            "slug": row.slug,
            "title": row.title,
            "category": row.category,
            "is_coding_role": row.is_coding_role,
            "syllabus": json.loads(row.syllabus_json) if row.syllabus_json else [],
            "evaluation_weights": json.loads(row.evaluation_weights_json)
            if row.evaluation_weights_json
            else (DEFAULT_CODING_WEIGHTS if row.is_coding_role else DEFAULT_NON_CODING_WEIGHTS),
            "description": row.description or f"Interview track for {row.title}.",
        }

    items = list(by_slug.values())
    if category:
        cat_l = category.strip().lower()
        items = [p for p in items if p["category"].lower() == cat_l]
    if q:
        ql = q.strip().lower()
        items = [
            p
            for p in items
            if ql in p["title"].lower() or ql in p["category"].lower() or ql in p["slug"]
        ]

    categories = sorted({p["category"] for p in by_slug.values()})
    return {"total": len(items), "categories": categories, "positions": items}


@router.get("/{slug}")
async def get_position_detail(slug: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(JobPosition).where(JobPosition.slug == slug))
    row = res.scalar_one_or_none()
    if row:
        return {
            "slug": row.slug,
            "title": row.title,
            "category": row.category,
            "is_coding_role": row.is_coding_role,
            "syllabus": json.loads(row.syllabus_json) if row.syllabus_json else [],
            "evaluation_weights": json.loads(row.evaluation_weights_json)
            if row.evaluation_weights_json
            else (DEFAULT_CODING_WEIGHTS if row.is_coding_role else DEFAULT_NON_CODING_WEIGHTS),
            "description": row.description or "",
        }
    for p in get_builtin_positions():
        if p["slug"] == slug:
            return p
    raise HTTPException(status_code=404, detail="Job position not found")


@router.post("", status_code=201)
async def create_position(
    payload: CreatePositionRequest,
    db: AsyncSession = Depends(get_db),
    _admin: dict = Depends(require_admin),
):
    """Allow administrators to add a new job position without code changes."""
    slug = (
        payload.title.strip()
        .lower()
        .replace("/", "-")
        .replace(".", "dot")
        .replace("++", "pp")
        .replace(" ", "-")
    )
    existing = await db.execute(select(JobPosition).where(JobPosition.slug == slug))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="A job position with this slug already exists.")

    weights = DEFAULT_CODING_WEIGHTS if payload.is_coding_role else DEFAULT_NON_CODING_WEIGHTS
    pos = JobPosition(
        slug=slug,
        title=payload.title.strip(),
        category=payload.category.strip(),
        description=payload.description or f"Interview track for {payload.title.strip()}.",
        syllabus_json=json.dumps(payload.syllabus),
        evaluation_weights_json=json.dumps(weights),
        is_coding_role=payload.is_coding_role,
        is_active=True,
    )
    db.add(pos)
    await db.commit()
    await db.refresh(pos)
    return {"slug": pos.slug, "title": pos.title, "category": pos.category, "is_coding_role": pos.is_coding_role}

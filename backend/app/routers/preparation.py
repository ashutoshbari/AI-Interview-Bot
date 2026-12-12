"""
Interview Preparation Portal API router (Module 9).
Provides position-wise syllabi, beginner/intermediate/advanced topics,
MCQs, scenario & project questions, progress tracking, bookmarks,
and personalized resume/JD recommendations.
"""

import json
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.candidate import Candidate
from app.models.platform import JobDescription, PrepProgress
from app.services.job_positions import find_position_by_title_or_slug, get_builtin_positions

router = APIRouter(prefix="/api/preparation", tags=["preparation"])


class PrepProgressUpdate(BaseModel):
    user_key: str
    position_slug: str
    topic_id: str
    completed: Optional[bool] = None
    bookmarked: Optional[bool] = None


def _build_position_portal(pos: Dict) -> Dict:
    syllabus = pos.get("syllabus") or []
    title = pos["title"]
    modules = []
    levels = ["Beginner", "Intermediate", "Advanced"]
    for idx, topic in enumerate(syllabus):
        lvl = levels[min(idx // 2, 2)]
        modules.append(
            {
                "topic_id": f"{pos['slug']}-m{idx+1}",
                "title": topic,
                "level": lvl,
                "summary": f"Core {title} interview concepts, trade-offs, and practical examples for {topic}.",
                "sample_questions": [
                    f"Explain the core principles of {topic} as used in a production {title} workflow.",
                    f"What common pitfalls or edge cases arise with {topic}, and how do you mitigate them?",
                ],
            }
        )

    mcqs = [
        {
            "id": f"{pos['slug']}-mcq-1",
            "question": f"When preparing for a {title} technical round, what makes an architecture explanation strongest?",
            "options": [
                "Listing buzzwords without context",
                "Explaining requirements, trade-offs, bottlenecks, and measurable outcomes",
                "Skipping edge cases and failure recovery",
                "Memorizing textbook definitions only",
            ],
            "correct_index": 1,
            "explanation": "Interviewers look for trade-off reasoning, constraints, and real-world failure handling.",
        },
        {
            "id": f"{pos['slug']}-mcq-2",
            "question": f"How should you present a project on your resume during a {title} interview?",
            "options": [
                "Describe only the team's overall goal",
                "State problem, your exact contribution, tech choices, challenges, and results",
                "Avoid discussing bugs or mistakes",
                "Read the resume bullet points word for word",
            ],
            "correct_index": 1,
            "explanation": "Clear personal ownership, technical reasoning, and quantified results stand out.",
        },
    ]

    return {
        "position": pos,
        "modules": modules,
        "mcqs": mcqs,
        "scenario_questions": [
            f"A key {title} deliverable is experiencing unexpected degradation in production. Walk through your triage plan.",
            f"How would you prioritize technical debt versus feature delivery for a {title} team?",
        ],
        "project_questions": [
            f"Walk through the architecture of your strongest {title} project and one decision you would revisit today.",
        ],
    }


@router.get("/catalog")
async def get_preparation_catalog(q: Optional[str] = Query(default=None)):
    positions = get_builtin_positions()
    if q:
        ql = q.strip().lower()
        positions = [p for p in positions if ql in p["title"].lower() or ql in p["category"].lower()]
    return {"total": len(positions), "positions": positions}


@router.get("/position/{slug}")
async def get_position_preparation(slug: str, user_key: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)):
    pos = find_position_by_title_or_slug(slug)
    portal = _build_position_portal(pos)

    progress_map: Dict[str, Dict] = {}
    if user_key:
        res = await db.execute(
            select(PrepProgress).where(
                PrepProgress.user_key == user_key,
                PrepProgress.position_slug == pos["slug"],
            )
        )
        for row in res.scalars().all():
            progress_map[row.topic_id] = {"completed": row.completed, "bookmarked": row.bookmarked}

    for mod in portal["modules"]:
        state = progress_map.get(mod["topic_id"], {})
        mod["completed"] = state.get("completed", False)
        mod["bookmarked"] = state.get("bookmarked", False)

    return portal


@router.post("/progress")
async def update_prep_progress(payload: PrepProgressUpdate, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(PrepProgress).where(
            PrepProgress.user_key == payload.user_key,
            PrepProgress.position_slug == payload.position_slug,
            PrepProgress.topic_id == payload.topic_id,
        )
    )
    row = res.scalar_one_or_none()
    if not row:
        row = PrepProgress(
            user_key=payload.user_key,
            position_slug=payload.position_slug,
            topic_id=payload.topic_id,
            completed=bool(payload.completed),
            bookmarked=bool(payload.bookmarked),
        )
        db.add(row)
    else:
        if payload.completed is not None:
            row.completed = payload.completed
        if payload.bookmarked is not None:
            row.bookmarked = payload.bookmarked
    await db.commit()
    return {"status": "saved", "topic_id": payload.topic_id, "completed": row.completed, "bookmarked": row.bookmarked}


@router.get("/recommendations/{candidate_id}")
async def get_personalized_recommendations(candidate_id: int, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = res.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    pos = find_position_by_title_or_slug(candidate.position or "Software Engineer")
    jd_res = await db.execute(
        select(JobDescription).where(JobDescription.candidate_id == candidate_id).order_by(JobDescription.id.desc())
    )
    jd_row = jd_res.scalars().first()
    missing_skills: List[str] = []
    if jd_row and jd_row.missing_skills_json:
        missing_skills = json.loads(jd_row.missing_skills_json)

    recommended_topics = list(dict.fromkeys(missing_skills + pos["syllabus"]))[:8]
    return {
        "candidate_id": candidate_id,
        "position": pos["title"],
        "position_slug": pos["slug"],
        "jd_missing_skills": missing_skills,
        "recommended_topics": recommended_topics,
    }

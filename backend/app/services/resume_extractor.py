"""
Deep Structured Resume Extraction Engine & JD Analysis Engine (Modules 3 & 4).
Processes the complete resume across all pages (no arbitrary 4k truncation),
extracts categorized skills, detailed projects, work history, education,
confidence scores, and performs Resume-JD skill gap & match analysis.
"""

import json
import logging
import re
from typing import Any, Dict, List

from openai import AsyncOpenAI

from app.config import settings
from app.utils.ai_utils import openai_safe_call

logger = logging.getLogger(__name__)
_client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY or "placeholder")

_RESUME_SYSTEM = (
    "You are a principal technical recruiter and structured resume parser. "
    "Extract ONLY facts present in the resume text. Never invent skills, companies, "
    "experience, or projects. Return strictly valid JSON."
)

_RESUME_PROMPT = """Analyze the complete resume text below (all pages) and extract a structured JSON profile.
Return ONLY valid JSON with these exact top-level keys:
{{
  "candidate_name": "string or empty",
  "contact": {{"email": "", "phone": "", "location": "", "links": []}},
  "professional_summary": "concise factual summary",
  "total_experience_years": 0.0,
  "seniority": "Fresher|Junior|Mid-level|Senior|Lead",
  "work_experience": [
    {{
      "company": "",
      "title": "",
      "duration": "",
      "responsibilities": [],
      "technologies": []
    }}
  ],
  "technical_skills": {{
    "programming_languages": [],
    "frameworks": [],
    "libraries": [],
    "databases": [],
    "cloud_technologies": [],
    "development_tools": [],
    "other_skills": []
  }},
  "projects": [
    {{
      "name": "",
      "problem_solved": "",
      "architecture": "",
      "technologies": [],
      "candidate_contribution": "",
      "implementation_details": "",
      "algorithms": [],
      "challenges": "",
      "results": ""
    }}
  ],
  "education": [{{"institution": "", "degree": "", "year": "", "score": ""}}],
  "certifications": [],
  "internships": [],
  "publications": [],
  "achievements": [],
  "confidence_scores": {{
    "overall": 0.85,
    "skills": 0.85,
    "projects": 0.85,
    "experience": 0.85
  }}
}}

Complete Resume Text:
{resume_text}
"""


def _heuristic_extract_resume(resume_text: str) -> Dict[str, Any]:
    """Deterministic fallback extractor when AI service is unavailable."""
    known_skills = [
        "Python", "Java", "C++", "JavaScript", "TypeScript", "SQL", "React", "Next.js",
        "Node.js", "FastAPI", "Django", "Flask", "Docker", "Kubernetes", "AWS", "Azure",
        "GCP", "PostgreSQL", "MongoDB", "Redis", "TensorFlow", "PyTorch", "YOLOv8",
        "OpenCV", "Git", "HTML", "CSS", "Tailwind", "Spring Boot", "GraphQL",
    ]
    lower = resume_text.lower()
    found = [s for s in known_skills if re.search(rf"\b{re.escape(s.lower())}\b", lower)]
    email_match = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", resume_text)
    return {
        "candidate_name": "",
        "contact": {
            "email": email_match.group(0) if email_match else "",
            "phone": "",
            "location": "",
            "links": [],
        },
        "professional_summary": resume_text[:300].replace("\n", " ").strip(),
        "total_experience_years": 0.0,
        "seniority": "Junior",
        "work_experience": [],
        "technical_skills": {
            "programming_languages": [s for s in found if s in {"Python", "Java", "C++", "JavaScript", "TypeScript", "SQL"}],
            "frameworks": [s for s in found if s in {"React", "Next.js", "FastAPI", "Django", "Flask", "Spring Boot"}],
            "libraries": [s for s in found if s in {"TensorFlow", "PyTorch", "YOLOv8", "OpenCV", "Tailwind"}],
            "databases": [s for s in found if s in {"PostgreSQL", "MongoDB", "Redis", "SQL"}],
            "cloud_technologies": [s for s in found if s in {"AWS", "Azure", "GCP", "Docker", "Kubernetes"}],
            "development_tools": [s for s in found if s in {"Git"}],
            "other_skills": [],
        },
        "projects": [],
        "education": [],
        "certifications": [],
        "internships": [],
        "publications": [],
        "achievements": [],
        "confidence_scores": {"overall": 0.55, "skills": 0.6, "projects": 0.3, "experience": 0.4},
    }


def flatten_skills(structured_resume: Dict[str, Any]) -> List[str]:
    tech = structured_resume.get("technical_skills") or {}
    if isinstance(tech, list):
        return [str(x) for x in tech]
    skills: List[str] = []
    for key in (
        "programming_languages",
        "frameworks",
        "libraries",
        "databases",
        "cloud_technologies",
        "development_tools",
        "other_skills",
    ):
        vals = tech.get(key) or []
        if isinstance(vals, list):
            skills.extend(str(v) for v in vals if v)
    # Also include legacy flat 'skills' key if present
    if isinstance(structured_resume.get("skills"), list):
        skills.extend(str(v) for v in structured_resume["skills"] if v)
    return list(dict.fromkeys(skills))


async def extract_structured_resume(resume_text: str) -> Dict[str, Any]:
    """Extract deep structured resume JSON across up to 16,000 chars of full resume text."""
    if not resume_text or len(resume_text.strip()) < 40:
        return _heuristic_extract_resume(resume_text or "")

    prompt = _RESUME_PROMPT.format(resume_text=resume_text[:16000])
    result = await openai_safe_call(
        _client.chat.completions.create,
        model=settings.OPENAI_MODEL,
        messages=[
            {"role": "system", "content": _RESUME_SYSTEM},
            {"role": "user", "content": prompt},
        ],
        temperature=0.15,
        max_tokens=2500,
        response_format={"type": "json_object"},
    )

    if result.get("error") or not result.get("data"):
        logger.warning(f"[ResumeExtractor] AI fallback triggered: {result.get('error')}")
        return _heuristic_extract_resume(resume_text)

    try:
        parsed = json.loads(result["data"].choices[0].message.content)
        # Ensure flat compatibility fields exist for downstream prompts
        flat_skills = flatten_skills(parsed)
        parsed["skills"] = flat_skills
        parsed["experience_years"] = parsed.get("total_experience_years", 0)
        parsed["top_projects"] = [
            p.get("name") for p in (parsed.get("projects") or []) if isinstance(p, dict) and p.get("name")
        ]
        parsed["summary"] = parsed.get("professional_summary", "")
        return parsed
    except Exception as exc:
        logger.error(f"[ResumeExtractor] Parse error: {exc}")
        return _heuristic_extract_resume(resume_text)


_JD_SYSTEM = (
    "You are an expert technical recruiter. Extract ONLY requirements explicitly stated "
    "in the Job Description. Never invent requirements. Return strictly valid JSON."
)

_JD_PROMPT = """Extract structured requirements from the Job Description and compare them against the candidate's resume profile.
Target Position: {position}

Job Description:
{jd_text}

Candidate Structured Profile (skills & experience):
{candidate_profile}

Return ONLY valid JSON:
{{
  "job_title": "",
  "required_experience": "",
  "seniority_level": "",
  "mandatory_skills": [],
  "preferred_skills": [],
  "programming_languages": [],
  "frameworks": [],
  "tools": [],
  "responsibilities": [],
  "domain_knowledge": [],
  "soft_skills": [],
  "match_score": 0,
  "matching_skills": [],
  "partially_matching_skills": [],
  "missing_skills": [],
  "experience_gaps": [],
  "important_interview_topics": [],
  "recommended_preparation_topics": []
}}
"""


async def analyze_job_description(
    jd_text: str,
    structured_resume: Dict[str, Any],
    position: str,
) -> Dict[str, Any]:
    """Parse optional JD and compute Resume-JD match % and skill gaps."""
    clean_jd = (jd_text or "").strip()
    if len(clean_jd) < 30:
        return {
            "job_title": position,
            "match_score": None,
            "mandatory_skills": [],
            "preferred_skills": [],
            "matching_skills": [],
            "missing_skills": [],
            "partially_matching_skills": [],
            "experience_gaps": [],
            "important_interview_topics": [],
            "recommended_preparation_topics": [],
        }

    compact_profile = {
        "skills": flatten_skills(structured_resume),
        "experience_years": structured_resume.get("total_experience_years", 0),
        "seniority": structured_resume.get("seniority", ""),
        "projects": [p.get("name") for p in (structured_resume.get("projects") or []) if isinstance(p, dict)],
    }

    prompt = _JD_PROMPT.format(
        position=position,
        jd_text=clean_jd[:10000],
        candidate_profile=json.dumps(compact_profile),
    )

    result = await openai_safe_call(
        _client.chat.completions.create,
        model=settings.OPENAI_MODEL,
        messages=[
            {"role": "system", "content": _JD_SYSTEM},
            {"role": "user", "content": prompt},
        ],
        temperature=0.2,
        max_tokens=1600,
        response_format={"type": "json_object"},
    )

    if result.get("error") or not result.get("data"):
        # Deterministic keyword match fallback
        cand_skills = {s.lower(): s for s in compact_profile["skills"]}
        jd_lower = clean_jd.lower()
        matched = [orig for low, orig in cand_skills.items() if low in jd_lower]
        score = round(min(95.0, max(35.0, len(matched) * 12.0)), 1) if matched else 50.0
        return {
            "job_title": position,
            "match_score": score,
            "mandatory_skills": matched,
            "preferred_skills": [],
            "matching_skills": matched,
            "partially_matching_skills": [],
            "missing_skills": [],
            "experience_gaps": [],
            "important_interview_topics": matched[:5],
            "recommended_preparation_topics": matched[:5],
        }

    try:
        parsed = json.loads(result["data"].choices[0].message.content)
        return parsed
    except Exception as exc:
        logger.error(f"[JDAnalyzer] Parse error: {exc}")
        return {"job_title": position, "match_score": 50.0, "matching_skills": [], "missing_skills": []}

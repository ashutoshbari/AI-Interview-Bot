"""
Evidence-Based Evaluation & 8-Section Scorecard Generator (Modules 10, 11, 12).
Computes role-weighted scores across 7 categories and produces structured
question-wise analysis, communication breakdown, skill gaps, and 7/30-day roadmaps.
"""

import json
import logging
from typing import Any, Dict, List, Optional

from openai import AsyncOpenAI

from app.config import settings
from app.services.job_positions import find_position_by_title_or_slug
from app.utils.ai_utils import openai_safe_call

logger = logging.getLogger(__name__)
client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY or "placeholder")


def get_performance_band(score: float) -> str:
    if score >= 85:
        return "Excellent"
    if score >= 70:
        return "Good"
    if score >= 55:
        return "Average"
    if score >= 40:
        return "Needs Improvement"
    return "Significant Improvement Required"


REPORT_PROMPT = """You are a principal technical interviewer at ASHVANCE TECH.
Generate an evidence-based, 8-section interview evaluation from the actual transcript and coding submissions below.
Never invent scores or reference answers not present in the transcript. Never infer emotion or personality from appearance or accent.

Candidate Name: {name}
Position: {position}
Questions Answered: {q_count}
Computed Category Scores (0-100): {category_scores}
Computed Overall Score (0-100): {overall_score} ({band})

Full Interview Transcript & Evidence:
{interview_data}

Coding Submissions:
{coding_data}

Return ONLY valid JSON:
{{
  "summary": "2-3 sentence evidence-based evaluation summary",
  "recommendation": "{band}",
  "strengths": [{{"title": "Strength", "detail": "Evidence from transcript"}}],
  "weaknesses": [{{"title": "Gap", "detail": "Specific gap observed"}}],
  "question_wise_evaluation": [
    {{
      "question": "...",
      "candidate_answer": "...",
      "what_was_good": "...",
      "what_was_missing": "...",
      "expected_answer": "...",
      "improved_sample_answer": "...",
      "score": 7.5,
      "explanation": "..."
    }}
  ],
  "communication_analysis": {{
    "clarity": "Assessment of clarity",
    "structure": "Assessment of structure (e.g. STAR)",
    "relevance": "Assessment of answer relevance",
    "technical_explanation": "Ability to explain technical concepts",
    "areas_for_improvement": ["Tip 1", "Tip 2"]
  }},
  "technical_skill_gaps": ["Concept 1", "Concept 2"],
  "personalized_improvement_plan": [
    {{
      "weakness": "Topic",
      "why_it_matters": "...",
      "what_to_learn": "...",
      "how_to_improve": "...",
      "practical_exercise": "...",
      "resource": "...",
      "expected_outcome": "..."
    }}
  ],
  "recommended_interview_questions": [
    {{
      "question": "Follow-up question based on resume/JD/weak areas",
      "expected_answer": "Detailed model answer",
      "explanation": "Why this question matters"
    }}
  ],
  "roadmap_7_day": ["Day 1-2: ...", "Day 3-4: ...", "Day 5-7: ..."],
  "roadmap_30_day": ["Week 1: ...", "Week 2: ...", "Week 3: ...", "Week 4: ..."],
  "improvement_plan": ["Action 1", "Action 2", "Action 3"],
  "upskilling_plan": [{{"topic": "Topic", "resource": "Resource", "priority": "High"}}],
  "interview_coaching": ["Tip 1", "Tip 2", "Tip 3"]
}}
"""


async def generate_final_report(
    candidate_name: str,
    position: str,
    interview_records: List[dict],
    coding_submissions: Optional[List[dict]] = None,
) -> Dict[str, Any]:
    """Generate an evidence-based 7-category, 8-section evaluation report."""
    pos_meta = find_position_by_title_or_slug(position or "Software Engineer")
    weights = pos_meta["evaluation_weights"]

    interview_data_str = ""
    answered_count = 0
    all_tech, all_clarity, all_depth, all_comm = [], [], [], []
    proj_scores, prob_scores, behav_scores = [], [], []

    for rec in interview_records:
        q_order = rec.get("question_order", 0)
        q_type = (rec.get("question_type") or "general").lower()
        question = rec.get("question") or ""
        answer = rec.get("answer")
        if not answer:
            continue

        answered_count += 1
        tech = float(rec.get("technical_score") or 5.0)
        clarity = float(rec.get("clarity_score") or 5.0)
        depth = float(rec.get("depth_score") or 5.0)
        comm = float(rec.get("communication_score") or 5.0)
        feedback = rec.get("feedback") or "N/A"

        all_tech.append(tech)
        all_clarity.append(clarity)
        all_depth.append(depth)
        all_comm.append(comm)
        if "project" in q_type:
            proj_scores.append((tech + depth) / 2.0)
        elif "problem" in q_type or "debug" in q_type:
            prob_scores.append((tech + depth) / 2.0)
        elif "behav" in q_type:
            behav_scores.append((clarity + comm) / 2.0)

        interview_data_str += (
            f"\nQ{q_order} [{q_type.upper()}]: {question}\n"
            f"Answer: {answer[:700]}\n"
            f"Scores: Tech={tech}/10 | Clarity={clarity}/10 | Depth={depth}/10 | Comm={comm}/10\n"
            f"Feedback: {feedback}\n---"
        )

    def _avg(lst, default=5.0):
        return round(sum(lst) / len(lst), 1) if lst else default

    avg_tech = _avg(all_tech)
    avg_clarity = _avg(all_clarity)
    avg_depth = _avg(all_depth)
    avg_comm = _avg(all_comm)
    avg_proj = _avg(proj_scores, (avg_tech + avg_depth) / 2.0)
    avg_prob = _avg(prob_scores, avg_depth)
    avg_behav = _avg(behav_scores, avg_comm)

    coding_list = [c for c in (coding_submissions or []) if c.get("locked", True)]
    coding_scores = [float(c["score"]) / 10.0 for c in coding_list if c.get("score") is not None]
    avg_coding = _avg(coding_scores, avg_tech if pos_meta["is_coding_role"] else 0.0)

    cat_scores_100 = {
        "technical_knowledge": round(avg_tech * 10, 1),
        "practical_implementation": round(avg_depth * 10, 1),
        "problem_solving": round(avg_prob * 10, 1),
        "communication_skills": round(avg_comm * 10, 1),
        "project_understanding": round(avg_proj * 10, 1),
        "coding_logical_thinking": round(avg_coding * 10, 1),
        "behavioral_responses": round(avg_behav * 10, 1),
    }

    overall = round(
        sum(cat_scores_100[k] * weights.get(k, 0.0) for k in cat_scores_100),
        1,
    )
    band = get_performance_band(overall)
    coding_str = json.dumps(coding_list)[:3500]

    # Build structured Coding & Problem-Solving section directly from verified DB submissions
    coding_evaluations_structured = []
    for c in coding_list:
        ai_eval = c.get("ai_evaluation") or {}
        if isinstance(ai_eval, str):
            try:
                ai_eval = json.loads(ai_eval)
            except Exception:
                ai_eval = {}
        passed_c = int(c.get("passed_cases") or 0)
        total_c = int(c.get("total_cases") or 0)
        coding_evaluations_structured.append({
            "problem_id": c.get("problem_id"),
            "problem_title": c.get("problem_title") or "Coding Problem",
            "problem_statement": c.get("problem_statement") or "",
            "language": c.get("language") or "python",
            "source_code": c.get("source_code") or "",
            "passed_cases": passed_c,
            "total_cases": total_c,
            "failed_cases": max(0, total_c - passed_c),
            "execution_time_ms": c.get("execution_time_ms"),
            "memory_used_kb": c.get("memory_used_kb"),
            "compile_error": c.get("compile_error") or "",
            "stderr": c.get("stderr") or "",
            "score": c.get("score"),
            "algorithm_correctness": ai_eval.get("algorithm_correctness") or c.get("feedback") or "Evaluated.",
            "time_complexity": c.get("time_complexity") or ai_eval.get("time_complexity") or "N/A",
            "space_complexity": c.get("space_complexity") or ai_eval.get("space_complexity") or "N/A",
            "code_quality": ai_eval.get("code_quality") or "Reviewed for readability and structure.",
            "strengths": ai_eval.get("strengths") or [],
            "mistakes_and_missing_edge_cases": ai_eval.get("mistakes_and_missing_edge_cases") or [],
            "expected_approach": ai_eval.get("expected_approach") or "",
            "optimized_solution": ai_eval.get("optimized_solution") or "",
            "recommended_practice_questions": ai_eval.get("recommended_practice_questions") or [],
            "feedback": c.get("feedback") or ai_eval.get("feedback") or "",
            "submitted_at": c.get("submitted_at"),
        })

    prompt = REPORT_PROMPT.format(
        name=candidate_name,
        position=position or "Software Engineer",
        q_count=answered_count,
        category_scores=json.dumps(cat_scores_100),
        overall_score=overall,
        band=band,
        interview_data=interview_data_str[:8000],
        coding_data=coding_str,
    )

    result_call = await openai_safe_call(
        client.chat.completions.create,
        model=settings.OPENAI_MODEL,
        messages=[
            {"role": "system", "content": "You are a principal technical interviewer. Return ONLY valid JSON."},
            {"role": "user", "content": prompt},
        ],
        temperature=0.3,
        max_tokens=3000,
        response_format={"type": "json_object"},
    )

    base_fields = {
        "overall_score": overall,
        "performance_band": band,
        "category_scores": cat_scores_100,
        "category_weights": weights,
        "technical_score": avg_tech,
        "problem_solving_score": avg_prob,
        "communication_score": avg_comm,
        "depth_score": avg_depth,
        "coding_score": round(avg_coding * 10, 1),
        "coding_evaluations": coding_evaluations_structured,
        "practice_disclaimer": "These scores are AI interview-practice feedback, not an automated hiring decision.",
    }

    if result_call.get("error") or not result_call.get("data"):
        return {
            **base_fields,
            "recommendation": band,
            "summary": f"{candidate_name} completed {answered_count} questions for {position}. Overall band: {band} ({overall}/100).",
            "strengths": [{"title": "Completed Assessment", "detail": f"Answered {answered_count} interview questions."}],
            "weaknesses": [{"title": "Detailed Synthesis Pending", "detail": "AI report synthesis fallback active."}],
            "question_wise_evaluation": [
                {
                    "question": r.get("question", ""),
                    "candidate_answer": r.get("answer", ""),
                    "what_was_good": r.get("feedback", ""),
                    "what_was_missing": "Review key architecture trade-offs.",
                    "expected_answer": "Structured explanation with concrete examples and complexity trade-offs.",
                    "improved_sample_answer": "Lead with the direct answer, explain design choices, and mention measurable outcomes.",
                    "score": r.get("technical_score", 5.0),
                    "explanation": r.get("feedback", ""),
                }
                for r in interview_records
                if r.get("answer")
            ],
            "communication_analysis": {
                "clarity": f"Average clarity score: {avg_clarity}/10.",
                "structure": "Use STAR for behavioral and Problem->Approach->Trade-offs for technical answers.",
                "relevance": "Stay focused on the specific question asked.",
                "technical_explanation": f"Average technical explanation: {avg_tech}/10.",
                "areas_for_improvement": ["Lead with key takeaways", "Include concrete metrics"],
            },
            "technical_skill_gaps": ["Deeper architectural trade-off explanation"],
            "personalized_improvement_plan": [],
            "recommended_interview_questions": [],
            "roadmap_7_day": ["Day 1-3: Review core role syllabus", "Day 4-7: Practice timed mock answers"],
            "roadmap_30_day": ["Week 1-2: Strengthen fundamentals & projects", "Week 3-4: Full mock interviews"],
            "improvement_plan": ["Practice structured answers", "Review core technical concepts"],
            "upskilling_plan": [{"topic": pos_meta["title"], "resource": "ASHVANCE TECH Prep Portal", "priority": "High"}],
            "interview_coaching": ["Use STAR method", "Quantify project impact"],
        }

    try:
        report = json.loads(result_call["data"].choices[0].message.content.strip())
        report.update(base_fields)
        report["recommendation"] = band
        return report
    except Exception as exc:
        logger.error(f"Report parse error: {exc}")
        return {**base_fields, "recommendation": band, "summary": f"Score: {overall}/100 ({band})."}

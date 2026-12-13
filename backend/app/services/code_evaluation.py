"""
CodeEvaluationService (Module 8 Upgrade).
Evaluates candidate coding submissions using actual sandbox test results plus
rigorous AI code review across correctness, complexity, edge cases, and readability.
Never awards full marks merely because code compiles.
"""

import json
import logging
from typing import Any, Dict, List

from app.utils.ai_utils import openai_safe_call

logger = logging.getLogger(__name__)


def _is_mostly_stub(source_code: str, starter_code: str = "") -> bool:
    cleaned = "".join(source_code.split())
    if len(cleaned) < 25:
        return True
    if starter_code and cleaned == "".join(starter_code.split()):
        return True
    # Detect untouched pass/return 0/return -1/return false/return {} stubs
    lower = source_code.lower()
    if "pass" in lower and len(source_code.strip().splitlines()) <= 4:
        return True
    return False


def _enforce_honest_score_cap(
    raw_score: float,
    exec_result: Dict[str, Any],
    source_code: str,
    starter_code: str = "",
) -> float:
    """Enforce strict rubric caps so compiling/failing solutions never get inflated scores."""
    score = max(0.0, min(100.0, float(raw_score)))

    if _is_mostly_stub(source_code, starter_code):
        return min(score, 15.0)

    if exec_result.get("compile_error"):
        return min(score, 15.0)

    sandbox_ok = bool(exec_result.get("sandbox_available"))
    passed = int(exec_result.get("passed_cases") or 0)
    total = int(exec_result.get("total_cases") or 0)

    if sandbox_ok and total > 0:
        if passed == 0:
            return min(score, 28.0)
        if passed < total:
            ratio_cap = 25.0 + (passed / total) * 55.0
            return min(score, round(ratio_cap, 1))
    return round(score, 1)


async def evaluate_coding_submission(
    problem: Dict[str, Any],
    language: str,
    source_code: str,
    exec_result: Dict[str, Any],
) -> Dict[str, Any]:
    """Produce a thorough, honest coding evaluation grounded in sandbox execution results."""
    starter = (problem.get("starter_code") or {}).get(language, "")
    passed = int(exec_result.get("passed_cases") or 0)
    total = int(exec_result.get("total_cases") or 0)
    sandbox_ok = bool(exec_result.get("sandbox_available"))
    compile_err = exec_result.get("compile_error") or ""
    stderr = exec_result.get("stderr") or ""

    prompt = f"""Evaluate this candidate coding submission for ASHVANCE TECH.
CRITICAL RULE: Do NOT award high marks merely because code compiles. Score strictly based on actual test-case outcomes, algorithmic correctness, time/space complexity, edge cases, and code quality.

Problem: {problem['title']} ({problem['difficulty']} - {problem['category']})
Statement: {problem['statement']}
Language: {language}
Sandbox Available: {sandbox_ok}
Execution Status: {exec_result.get('status')}
Test Cases Passed: {passed}/{total}
Execution Time (ms): {exec_result.get('execution_time_ms')}
Memory Used (KB): {exec_result.get('memory_used_kb')}
Compilation Error: {compile_err[:800] or 'None'}
Runtime Error: {stderr[:800] or 'None'}
Test Case Details: {json.dumps(exec_result.get('test_results', []))[:1800]}

Candidate Source Code:
```{language}
{source_code[:8000]}
```

Return ONLY valid JSON:
{{
  "score": 0,
  "algorithm_correctness": "Clear 1-2 sentence assessment of algorithmic correctness.",
  "time_complexity": "e.g. O(n)",
  "space_complexity": "e.g. O(n)",
  "code_quality": "Assessment of readability, naming, modularity, and error handling.",
  "strengths": ["Strength 1"],
  "mistakes_and_missing_edge_cases": ["Issue or edge case 1"],
  "expected_approach": "Concise explanation of the optimal approach.",
  "optimized_solution": "Clean reference solution or pseudocode in {language}.",
  "recommended_practice_questions": ["Practice problem 1", "Practice problem 2"],
  "feedback": "Concise 2-sentence constructive evaluation summary."
}}
"""

    res = await openai_safe_call(
        None,
        model="gemini",
        messages=[
            {
                "role": "system",
                "content": "You are a principal software engineer conducting a strict coding evaluation. Return ONLY valid JSON.",
            },
            {"role": "user", "content": prompt},
        ],
        temperature=0.2,
        max_tokens=1400,
        response_format={"type": "json_object"},
    )

    if not res.get("error") and res.get("data"):
        try:
            parsed = json.loads(res["data"].choices[0].message.content.strip())
            honest_score = _enforce_honest_score_cap(
                parsed.get("score", 0),
                exec_result,
                source_code,
                starter,
            )
            return {
                "score": honest_score,
                "algorithm_correctness": str(parsed.get("algorithm_correctness") or "Evaluated against test cases."),
                "time_complexity": str(parsed.get("time_complexity") or "Not determined"),
                "space_complexity": str(parsed.get("space_complexity") or "Not determined"),
                "code_quality": str(parsed.get("code_quality") or "Standard structure."),
                "strengths": list(parsed.get("strengths") or []),
                "mistakes_and_missing_edge_cases": list(parsed.get("mistakes_and_missing_edge_cases") or []),
                "expected_approach": str(parsed.get("expected_approach") or ""),
                "optimized_solution": str(parsed.get("optimized_solution") or ""),
                "recommended_practice_questions": list(parsed.get("recommended_practice_questions") or []),
                "feedback": str(parsed.get("feedback") or "Solution evaluated."),
            }
        except Exception as exc:
            logger.warning("Coding AI evaluation parse failed: %s", exc)

    # Deterministic honest fallback when AI is unavailable
    if compile_err:
        base_score = 10.0
        corr = "Solution failed to compile."
        fb = f"Compilation failed ({compile_err[:120]}). Fix syntax/type errors before submitting."
    elif _is_mostly_stub(source_code, starter):
        base_score = 10.0
        corr = "Starter template was not implemented."
        fb = "Submitted code contains only boilerplate/stub logic without a complete implementation."
    elif sandbox_ok and total > 0:
        ratio = passed / total
        base_score = round(15.0 + ratio * 75.0, 1)
        corr = f"Passed {passed} of {total} automated test cases."
        fb = f"Passed {passed}/{total} test cases in {language}. Review edge cases and optimal complexity."
    else:
        base_score = 45.0
        corr = "Sandbox unavailable during submission; static baseline assigned."
        fb = "Code saved for review; remote sandbox was unavailable at submission time."

    honest_score = _enforce_honest_score_cap(base_score, exec_result, source_code, starter)
    return {
        "score": honest_score,
        "algorithm_correctness": corr,
        "time_complexity": "Pending detailed complexity review",
        "space_complexity": "Pending detailed complexity review",
        "code_quality": "Reviewed structurally.",
        "strengths": ["Attempted solution in " + language] if not _is_mostly_stub(source_code, starter) else [],
        "mistakes_and_missing_edge_cases": (
            [compile_err[:200]] if compile_err else (["Failed one or more test cases"] if passed < total else [])
        ),
        "expected_approach": f"Apply optimal {problem.get('category', 'algorithmic')} approach.",
        "optimized_solution": "",
        "recommended_practice_questions": [problem.get("title", "Array & Hash Map Practice")],
        "feedback": fb,
    }

"""
Sandboxed Coding Interview Engine Facade (Module 8).
Preserves backward-compatible imports while delegating to the modular
CodingQuestionService, CodeExecutionService, and CodeEvaluationService.
"""

from typing import Any, Dict, Optional

from app.services.code_evaluation import evaluate_coding_submission
from app.services.code_execution import execute_single, run_test_suite
from app.services.coding_questions import (
    CODING_PROBLEMS,
    LANGUAGE_METADATA,
    SUPPORTED_LANGUAGES,
    get_problem,
)


async def execute_in_remote_sandbox(
    language: str, source_code: str, stdin_data: str = ""
) -> Optional[Dict[str, Any]]:
    res = await execute_single(language, source_code, stdin_data)
    if not res.get("sandbox_available"):
        return None
    return res


async def evaluate_coding_solution(
    problem: Dict[str, Any],
    language: str,
    source_code: str,
) -> Dict[str, Any]:
    exec_result = await run_test_suite(
        problem=problem,
        language=language,
        source_code=source_code,
        include_hidden=False,
    )
    eval_result = await evaluate_coding_submission(
        problem=problem,
        language=language,
        source_code=source_code,
        exec_result=exec_result,
    )
    return {
        **exec_result,
        **eval_result,
    }


__all__ = [
    "CODING_PROBLEMS",
    "LANGUAGE_METADATA",
    "SUPPORTED_LANGUAGES",
    "get_problem",
    "execute_in_remote_sandbox",
    "evaluate_coding_solution",
]

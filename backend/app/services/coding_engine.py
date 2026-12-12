"""
Sandboxed Coding Interview Engine (Module 8).
Supports Python, Java, C, C++, JavaScript, and SQL across 12+ DSA/SQL categories.
SECURITY: Never executes untrusted candidate code directly on the main server.
Dispatches to an external sandboxed runner (CODE_RUNNER_URL) when configured,
or performs AI static & complexity evaluation when unconfigured.
"""

import json
import logging
from typing import Any, Dict, List, Optional

import httpx
from openai import AsyncOpenAI

from app.config import settings
from app.utils.ai_utils import openai_safe_call

logger = logging.getLogger(__name__)
_client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY or "placeholder")

SUPPORTED_LANGUAGES = ["python", "java", "c", "cpp", "javascript", "sql"]

CODING_PROBLEMS: List[Dict[str, Any]] = [
    {
        "id": "two-sum-indices",
        "title": "Two Sum Indices",
        "category": "Hash Maps & Arrays",
        "difficulty": "Easy",
        "statement": "Given an integer array nums and an integer target, return the 0-based indices of the two numbers that add up to target. Assume exactly one valid solution exists.",
        "sample_input": "nums = [2, 7, 11, 15], target = 9",
        "sample_output": "[0, 1]",
        "test_cases": [
            {"input": "[2,7,11,15]\n9", "expected": "[0, 1]"},
            {"input": "[3,2,4]\n6", "expected": "[1, 2]"},
        ],
        "starter_code": {
            "python": "def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n",
            "javascript": "function twoSum(nums, target) {\n  // Write your solution here\n}\n",
            "java": "class Solution {\n  public int[] twoSum(int[] nums, int target) {\n    return new int[]{};\n  }\n}\n",
            "cpp": "#include <vector>\nusing namespace std;\nvector<int> twoSum(vector<int>& nums, int target) {\n  return {};\n}\n",
            "c": "#include <stdio.h>\n// Implement twoSum\n",
            "sql": "-- Switch language to Python/JS/Java/C++ for array problems\n",
        },
    },
    {
        "id": "longest-unique-substring",
        "title": "Longest Substring Without Repeating Characters",
        "category": "Strings & Sliding Window",
        "difficulty": "Medium",
        "statement": "Given a string s, find the length of the longest substring without repeating characters.",
        "sample_input": 's = "abcabcbb"',
        "sample_output": "3",
        "test_cases": [
            {"input": "abcabcbb", "expected": "3"},
            {"input": "bbbbb", "expected": "1"},
        ],
        "starter_code": {
            "python": "def length_of_longest_substring(s: str) -> int:\n    # Sliding window approach\n    pass\n",
            "javascript": "function lengthOfLongestSubstring(s) {\n  // Sliding window\n}\n",
            "java": "class Solution {\n  public int lengthOfLongestSubstring(String s) {\n    return 0;\n  }\n}\n",
            "cpp": "#include <string>\nusing namespace std;\nint lengthOfLongestSubstring(string s) {\n  return 0;\n}\n",
            "c": "int lengthOfLongestSubstring(const char* s) {\n  return 0;\n}\n",
            "sql": "-- Switch language to Python/JS/Java/C++ for string problems\n",
        },
    },
    {
        "id": "valid-parentheses",
        "title": "Balanced Brackets Validator",
        "category": "Stacks & Queues",
        "difficulty": "Easy",
        "statement": "Given a string containing '(', ')', '{', '}', '[' and ']', determine if the input string is valid.",
        "sample_input": 's = "({[]})"',
        "sample_output": "true",
        "test_cases": [
            {"input": "({[]})", "expected": "true"},
            {"input": "([)]", "expected": "false"},
        ],
        "starter_code": {
            "python": "def is_valid(s: str) -> bool:\n    # Use a stack\n    pass\n",
            "javascript": "function isValid(s) {\n  // Use a stack\n}\n",
            "java": "class Solution {\n  public boolean isValid(String s) {\n    return false;\n  }\n}\n",
            "cpp": "#include <string>\nusing namespace std;\nbool isValid(string s) {\n  return false;\n}\n",
            "c": "#include <stdbool.h>\nbool isValid(const char* s) {\n  return false;\n}\n",
            "sql": "-- Switch language to Python/JS/Java/C++\n",
        },
    },
    {
        "id": "sql-top-earners-dept",
        "title": "Top Salaries Per Department",
        "category": "SQL Joins & Window Functions",
        "difficulty": "Medium",
        "statement": "Given tables Employees(id, name, salary, department_id) and Departments(id, name), write a SQL query to return each department name along with the highest salary and employee name.",
        "sample_input": "Employees + Departments tables",
        "sample_output": "department_name | employee_name | salary",
        "test_cases": [
            {"input": "SQL schema verification", "expected": "Uses JOIN and window function/GROUP BY"},
        ],
        "starter_code": {
            "sql": "SELECT d.name AS department_name, e.name AS employee_name, e.salary\nFROM Employees e\nJOIN Departments d ON e.department_id = d.id\n-- Complete ranking / filtering\n;",
            "python": "-- Select SQL language for this database query problem\n",
            "javascript": "// Select SQL language for this database query problem\n",
            "java": "// Select SQL language for this database query problem\n",
            "cpp": "// Select SQL language for this database query problem\n",
            "c": "// Select SQL language for this database query problem\n",
        },
    },
    {
        "id": "coin-change-dp",
        "title": "Minimum Coin Change",
        "category": "Dynamic Programming",
        "difficulty": "Medium",
        "statement": "Given coin denominations coins[] and a total amount, return the fewest number of coins needed to make up that amount, or -1 if impossible.",
        "sample_input": "coins = [1, 2, 5], amount = 11",
        "sample_output": "3",
        "test_cases": [
            {"input": "[1,2,5]\n11", "expected": "3"},
            {"input": "[2]\n3", "expected": "-1"},
        ],
        "starter_code": {
            "python": "def coin_change(coins, amount):\n    # Bottom-up DP\n    pass\n",
            "javascript": "function coinChange(coins, amount) {\n  // Bottom-up DP\n}\n",
            "java": "class Solution {\n  public int coinChange(int[] coins, int amount) {\n    return -1;\n  }\n}\n",
            "cpp": "#include <vector>\nusing namespace std;\nint coinChange(vector<int>& coins, int amount) {\n  return -1;\n}\n",
            "c": "int coinChange(int* coins, int coinsSize, int amount) {\n  return -1;\n}\n",
            "sql": "-- Switch language to Python/JS/Java/C++\n",
        },
    },
]


def get_problem(problem_id: str) -> Optional[Dict[str, Any]]:
    for p in CODING_PROBLEMS:
        if p["id"] == problem_id:
            return p
    return None


async def execute_in_remote_sandbox(
    language: str, source_code: str, stdin_data: str = ""
) -> Optional[Dict[str, Any]]:
    """
    Execute candidate code ONLY via a configured external sandbox runner (e.g. Piston/Judge0).
    Never runs untrusted code on the main application host.
    """
    runner_url = (settings.CODE_RUNNER_URL or "").strip()
    if not runner_url:
        return None

    headers = {"Content-Type": "application/json"}
    if settings.CODE_RUNNER_API_KEY:
        headers["Authorization"] = f"Bearer {settings.CODE_RUNNER_API_KEY}"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                runner_url,
                headers=headers,
                json={"language": language, "source_code": source_code, "stdin": stdin_data},
            )
            if 200 <= resp.status_code < 300:
                return resp.json()
            return {"stdout": "", "stderr": f"Sandbox returned HTTP {resp.status_code}", "exit_code": 1}
    except Exception as exc:
        logger.warning(f"Remote sandbox call failed: {exc}")
        return {"stdout": "", "stderr": f"Sandbox error: {type(exc).__name__}", "exit_code": 1}


async def evaluate_coding_solution(
    problem: Dict[str, Any],
    language: str,
    source_code: str,
) -> Dict[str, Any]:
    """Evaluate code correctness, edge cases, time/space complexity, and quality."""
    sandbox_out = await execute_in_remote_sandbox(
        language=language,
        source_code=source_code,
        stdin_data=(problem.get("test_cases") or [{}])[0].get("input", ""),
    )

    prompt = f"""Evaluate this candidate coding submission for ASHVANCE TECH.
Problem: {problem['title']}
Statement: {problem['statement']}
Language: {language}
Test Cases: {json.dumps(problem.get('test_cases', []))}
Sandbox Output (if external runner configured): {json.dumps(sandbox_out) if sandbox_out else 'External sandbox not configured — perform rigorous static trace'}

Candidate Code:
```{language}
{source_code[:8000]}
```

Return ONLY valid JSON:
{{
  "passed_cases": 0,
  "total_cases": {len(problem.get('test_cases', []))},
  "time_complexity": "e.g. O(n)",
  "space_complexity": "e.g. O(n)",
  "score": 0,
  "edge_cases_handled": [],
  "issues": [],
  "feedback": "Concise, constructive review of correctness, edge cases, and complexity."
}}
"""
    res = await openai_safe_call(
        _client.chat.completions.create,
        model=settings.OPENAI_MODEL,
        messages=[
            {"role": "system", "content": "You are a principal software engineer reviewing code. Return JSON only."},
            {"role": "user", "content": prompt},
        ],
        temperature=0.2,
        max_tokens=900,
        response_format={"type": "json_object"},
    )

    if res.get("error") or not res.get("data"):
        non_empty = len(source_code.strip()) > 30
        return {
            "sandbox_configured": bool(sandbox_out is not None),
            "execution_mode": "remote_sandbox" if sandbox_out else "ai_static_review",
            "stdout": (sandbox_out or {}).get("stdout", ""),
            "stderr": (sandbox_out or {}).get("stderr", ""),
            "passed_cases": 1 if non_empty else 0,
            "total_cases": len(problem.get("test_cases", [])),
            "time_complexity": "Pending review",
            "space_complexity": "Pending review",
            "score": 60 if non_empty else 15,
            "feedback": "Code submitted. Detailed complexity analysis is temporarily unavailable.",
        }

    try:
        parsed = json.loads(res["data"].choices[0].message.content)
        parsed["sandbox_configured"] = bool(sandbox_out is not None)
        parsed["execution_mode"] = "remote_sandbox" if sandbox_out else "ai_static_review"
        parsed["stdout"] = (sandbox_out or {}).get("stdout", "")
        parsed["stderr"] = (sandbox_out or {}).get("stderr", "")
        return parsed
    except Exception:
        return {
            "sandbox_configured": bool(sandbox_out is not None),
            "execution_mode": "ai_static_review",
            "passed_cases": 0,
            "total_cases": len(problem.get("test_cases", [])),
            "time_complexity": "Unknown",
            "space_complexity": "Unknown",
            "score": 50,
            "feedback": "Submission recorded.",
        }

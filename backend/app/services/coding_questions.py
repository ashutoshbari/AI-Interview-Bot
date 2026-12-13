"""
CodingQuestionService (Module 8 Upgrade).
Manages 10-language coding & SQL problems, role-based problem selection,
sample & hidden test cases, starter code templates, and deterministic driver harnesses.
"""

import json
import re
from typing import Any, Dict, List, Optional

SUPPORTED_LANGUAGES: List[str] = [
    "python",
    "java",
    "c",
    "cpp",
    "javascript",
    "typescript",
    "csharp",
    "go",
    "php",
    "sql",
]

LANGUAGE_METADATA: Dict[str, Dict[str, Any]] = {
    "python": {"label": "Python 3", "monaco": "python", "ext": "py", "judge0_id": 100},
    "java": {"label": "Java 17", "monaco": "java", "ext": "java", "judge0_id": 91},
    "c": {"label": "C (GCC 14)", "monaco": "c", "ext": "c", "judge0_id": 103},
    "cpp": {"label": "C++ (GCC 14)", "monaco": "cpp", "ext": "cpp", "judge0_id": 105},
    "javascript": {"label": "JavaScript (Node 22)", "monaco": "javascript", "ext": "js", "judge0_id": 102},
    "typescript": {"label": "TypeScript 5", "monaco": "typescript", "ext": "ts", "judge0_id": 101},
    "csharp": {"label": "C# (.NET/Mono)", "monaco": "csharp", "ext": "cs", "judge0_id": 51},
    "go": {"label": "Go 1.23", "monaco": "go", "ext": "go", "judge0_id": 107},
    "php": {"label": "PHP 8.3", "monaco": "php", "ext": "php", "judge0_id": 98},
    "sql": {"label": "SQL (SQLite)", "monaco": "sql", "ext": "sql", "judge0_id": 82},
}

CODING_PROBLEMS: List[Dict[str, Any]] = [
    {
        "id": "two-sum-indices",
        "title": "Two Sum Indices",
        "category": "Hash Maps & Arrays",
        "difficulty": "Easy",
        "statement": (
            "Given an integer array `nums` and an integer `target`, return the 0-based indices "
            "of the two numbers that add up to `target` (smaller index first). "
            "You may assume each input has exactly one valid solution and you may not use the same element twice."
        ),
        "constraints": [
            "2 <= nums.length <= 10^4",
            "-10^9 <= nums[i] <= 10^9",
            "Target O(n) time complexity using a hash map.",
        ],
        "sample_input": "nums = [2, 7, 11, 15], target = 9",
        "sample_output": "[0, 1]",
        "test_cases": [
            {"input": "[2,7,11,15]\n9", "expected": "[0,1]", "hidden": False},
            {"input": "[3,2,4]\n6", "expected": "[1,2]", "hidden": False},
            {"input": "[3,3]\n6", "expected": "[0,1]", "hidden": True},
            {"input": "[-3,4,3,90]\n0", "expected": "[0,2]", "hidden": True},
        ],
        "starter_code": {
            "python": (
                "def two_sum(nums: list[int], target: int) -> list[int]:\n"
                "    # Return the 0-based indices [i, j] such that nums[i] + nums[j] == target\n"
                "    pass\n"
            ),
            "javascript": (
                "function twoSum(nums, target) {\n"
                "  // Return [i, j] such that nums[i] + nums[j] === target\n"
                "  return [];\n"
                "}\n"
            ),
            "typescript": (
                "function twoSum(nums: number[], target: number): number[] {\n"
                "  // Return [i, j] such that nums[i] + nums[j] === target\n"
                "  return [];\n"
                "}\n"
            ),
            "java": (
                "class Solution {\n"
                "    public int[] twoSum(int[] nums, int target) {\n"
                "        // Return new int[]{i, j}\n"
                "        return new int[]{};\n"
                "    }\n"
                "}\n"
            ),
            "cpp": (
                "#include <vector>\n"
                "#include <unordered_map>\n"
                "using namespace std;\n\n"
                "vector<int> twoSum(vector<int>& nums, int target) {\n"
                "    // Return {i, j}\n"
                "    return {};\n"
                "}\n"
            ),
            "c": (
                "#include <stdlib.h>\n\n"
                "/* Return malloc'd int array of size 2 and set *returnSize = 2 */\n"
                "int* twoSum(const int* nums, int numsSize, int target, int* returnSize) {\n"
                "    *returnSize = 2;\n"
                "    int* res = (int*)malloc(2 * sizeof(int));\n"
                "    res[0] = 0; res[1] = 1;\n"
                "    return res;\n"
                "}\n"
            ),
            "csharp": (
                "public class Solution {\n"
                "    public int[] TwoSum(int[] nums, int target) {\n"
                "        // Return new int[] { i, j } (System & System.Collections.Generic are imported)\n"
                "        return new int[0];\n"
                "    }\n"
                "}\n"
            ),
            "go": (
                "func twoSum(nums []int, target int) []int {\n"
                "    // Return []int{i, j}\n"
                "    return []int{}\n"
                "}\n"
            ),
            "php": (
                "<?php\n"
                "function twoSum($nums, $target) {\n"
                "    // Return [$i, $j]\n"
                "    return [];\n"
                "}\n"
            ),
            "sql": "-- Switch to Python, JavaScript, Java, C++, Go, C#, PHP, TypeScript, or C for array problems.\nSELECT 'Switch to a programming language for Two Sum' AS message;\n",
        },
    },
    {
        "id": "longest-unique-substring",
        "title": "Longest Substring Without Repeating Characters",
        "category": "Strings & Sliding Window",
        "difficulty": "Medium",
        "statement": (
            "Given a string `s`, find the length of the longest substring without repeating characters."
        ),
        "constraints": [
            "0 <= s.length <= 5 * 10^4",
            "s consists of English letters, digits, symbols and spaces.",
            "Target O(n) time complexity using a sliding window.",
        ],
        "sample_input": 's = "abcabcbb"',
        "sample_output": "3",
        "test_cases": [
            {"input": "abcabcbb", "expected": "3", "hidden": False},
            {"input": "bbbbb", "expected": "1", "hidden": False},
            {"input": "pwwkew", "expected": "3", "hidden": True},
            {"input": "dvdf", "expected": "3", "hidden": True},
        ],
        "starter_code": {
            "python": (
                "def length_of_longest_substring(s: str) -> int:\n"
                "    # Sliding window approach\n"
                "    pass\n"
            ),
            "javascript": (
                "function lengthOfLongestSubstring(s) {\n"
                "  // Sliding window\n"
                "  return 0;\n"
                "}\n"
            ),
            "typescript": (
                "function lengthOfLongestSubstring(s: string): number {\n"
                "  // Sliding window\n"
                "  return 0;\n"
                "}\n"
            ),
            "java": (
                "class Solution {\n"
                "    public int lengthOfLongestSubstring(String s) {\n"
                "        return 0;\n"
                "    }\n"
                "}\n"
            ),
            "cpp": (
                "#include <string>\n"
                "#include <unordered_map>\n"
                "using namespace std;\n\n"
                "int lengthOfLongestSubstring(string s) {\n"
                "    return 0;\n"
                "}\n"
            ),
            "c": (
                "#include <string.h>\n\n"
                "int lengthOfLongestSubstring(const char* s) {\n"
                "    return 0;\n"
                "}\n"
            ),
            "csharp": (
                "public class Solution {\n"
                "    public int LengthOfLongestSubstring(string s) {\n"
                "        return 0;\n"
                "    }\n"
                "}\n"
            ),
            "go": (
                "func lengthOfLongestSubstring(s string) int {\n"
                "    return 0\n"
                "}\n"
            ),
            "php": (
                "<?php\n"
                "function lengthOfLongestSubstring($s) {\n"
                "    return 0;\n"
                "}\n"
            ),
            "sql": "-- Switch to a programming language for string sliding-window problems.\nSELECT 'Switch to a programming language' AS message;\n",
        },
    },
    {
        "id": "valid-parentheses",
        "title": "Balanced Brackets Validator",
        "category": "Stacks & Queues",
        "difficulty": "Easy",
        "statement": (
            "Given a string `s` containing just the characters `'('`, `')'`, `'{'`, `'}'`, `'['` and `']'`, "
            "determine if the input string has valid, properly nested and closed brackets. Return `true` or `false`."
        ),
        "constraints": [
            "1 <= s.length <= 10^4",
            "Target O(n) time and O(n) space complexity using a stack.",
        ],
        "sample_input": 's = "({[]})"',
        "sample_output": "true",
        "test_cases": [
            {"input": "({[]})", "expected": "true", "hidden": False},
            {"input": "([)]", "expected": "false", "hidden": False},
            {"input": "()[]{}", "expected": "true", "hidden": True},
            {"input": "(((", "expected": "false", "hidden": True},
        ],
        "starter_code": {
            "python": (
                "def is_valid(s: str) -> bool:\n"
                "    # Use a stack\n"
                "    pass\n"
            ),
            "javascript": (
                "function isValid(s) {\n"
                "  // Use a stack\n"
                "  return false;\n"
                "}\n"
            ),
            "typescript": (
                "function isValid(s: string): boolean {\n"
                "  // Use a stack\n"
                "  return false;\n"
                "}\n"
            ),
            "java": (
                "class Solution {\n"
                "    public boolean isValid(String s) {\n"
                "        return false;\n"
                "    }\n"
                "}\n"
            ),
            "cpp": (
                "#include <string>\n"
                "#include <stack>\n"
                "using namespace std;\n\n"
                "bool isValid(string s) {\n"
                "    return false;\n"
                "}\n"
            ),
            "c": (
                "#include <stdbool.h>\n"
                "#include <string.h>\n\n"
                "bool isValid(const char* s) {\n"
                "    return false;\n"
                "}\n"
            ),
            "csharp": (
                "public class Solution {\n"
                "    public bool IsValid(string s) {\n"
                "        return false;\n"
                "    }\n"
                "}\n"
            ),
            "go": (
                "func isValid(s string) bool {\n"
                "    return false\n"
                "}\n"
            ),
            "php": (
                "<?php\n"
                "function isValid($s) {\n"
                "    return false;\n"
                "}\n"
            ),
            "sql": "-- Switch to a programming language for stack problems.\nSELECT 'Switch to a programming language' AS message;\n",
        },
    },
    {
        "id": "coin-change-dp",
        "title": "Minimum Coin Change",
        "category": "Dynamic Programming",
        "difficulty": "Medium",
        "statement": (
            "Given an integer array `coins` representing coin denominations and an integer `amount`, "
            "return the fewest number of coins needed to make up that amount. "
            "If that amount cannot be made up by any combination of the coins, return `-1`."
        ),
        "constraints": [
            "1 <= coins.length <= 12",
            "0 <= amount <= 10^4",
            "Target O(amount * len(coins)) time complexity using bottom-up DP.",
        ],
        "sample_input": "coins = [1, 2, 5], amount = 11",
        "sample_output": "3",
        "test_cases": [
            {"input": "[1,2,5]\n11", "expected": "3", "hidden": False},
            {"input": "[2]\n3", "expected": "-1", "hidden": False},
            {"input": "[1]\n0", "expected": "0", "hidden": True},
            {"input": "[1,3,4]\n6", "expected": "2", "hidden": True},
        ],
        "starter_code": {
            "python": (
                "def coin_change(coins: list[int], amount: int) -> int:\n"
                "    # Bottom-up Dynamic Programming\n"
                "    pass\n"
            ),
            "javascript": (
                "function coinChange(coins, amount) {\n"
                "  // Bottom-up DP\n"
                "  return -1;\n"
                "}\n"
            ),
            "typescript": (
                "function coinChange(coins: number[], amount: number): number {\n"
                "  // Bottom-up DP\n"
                "  return -1;\n"
                "}\n"
            ),
            "java": (
                "class Solution {\n"
                "    public int coinChange(int[] coins, int amount) {\n"
                "        return -1;\n"
                "    }\n"
                "}\n"
            ),
            "cpp": (
                "#include <vector>\n"
                "#include <algorithm>\n"
                "using namespace std;\n\n"
                "int coinChange(vector<int>& coins, int amount) {\n"
                "    return -1;\n"
                "}\n"
            ),
            "c": (
                "#include <stdlib.h>\n\n"
                "int coinChange(const int* coins, int coinsSize, int amount) {\n"
                "    return -1;\n"
                "}\n"
            ),
            "csharp": (
                "public class Solution {\n"
                "    public int CoinChange(int[] coins, int amount) {\n"
                "        return -1;\n"
                "    }\n"
                "}\n"
            ),
            "go": (
                "func coinChange(coins []int, amount int) int {\n"
                "    return -1\n"
                "}\n"
            ),
            "php": (
                "<?php\n"
                "function coinChange($coins, $amount) {\n"
                "    return -1;\n"
                "}\n"
            ),
            "sql": "-- Switch to a programming language for DP problems.\nSELECT 'Switch to a programming language' AS message;\n",
        },
    },
    {
        "id": "sql-top-earners-dept",
        "title": "Top Salaries Per Department",
        "category": "SQL Joins & Window Functions",
        "difficulty": "Medium",
        "statement": (
            "Given tables `Employees(id, name, salary, department_id)` and `Departments(id, name)`, "
            "write a SQL query returning `department_name`, `employee_name`, `salary` for the highest-paid "
            "employee in each department, ordered by `department_name` ASC."
        ),
        "constraints": [
            "Tables: Employees(id INT, name TEXT, salary INT, department_id INT) and Departments(id INT, name TEXT).",
            "Order output rows by department_name ASC, employee_name ASC.",
        ],
        "sample_input": "Employees + Departments SQLite tables",
        "sample_output": "Engineering|Alice|120000\nMarketing|Bob|95000",
        "sql_setup": (
            "CREATE TABLE Departments (id INT PRIMARY KEY, name TEXT);\n"
            "CREATE TABLE Employees (id INT PRIMARY KEY, name TEXT, salary INT, department_id INT);\n"
            "INSERT INTO Departments VALUES (1, 'Engineering'), (2, 'Marketing');\n"
            "INSERT INTO Employees VALUES (1, 'Alice', 120000, 1), (2, 'Charlie', 105000, 1), (3, 'Bob', 95000, 2), (4, 'Dana', 88000, 2);\n"
        ),
        "sql_hidden_setup": (
            "CREATE TABLE Departments (id INT PRIMARY KEY, name TEXT);\n"
            "CREATE TABLE Employees (id INT PRIMARY KEY, name TEXT, salary INT, department_id INT);\n"
            "INSERT INTO Departments VALUES (1, 'AI Research'), (2, 'Platform'), (3, 'Sales');\n"
            "INSERT INTO Employees VALUES (1, 'Neha', 145000, 1), (2, 'Rohan', 130000, 1), (3, 'Arjun', 140000, 2), (4, 'Meera', 110000, 3);\n"
        ),
        "test_cases": [
            {
                "input": "default_dataset",
                "expected": "Engineering|Alice|120000\nMarketing|Bob|95000",
                "hidden": False,
            },
            {
                "input": "hidden_dataset",
                "expected": "AI Research|Neha|145000\nPlatform|Arjun|140000\nSales|Meera|110000",
                "hidden": True,
            },
        ],
        "starter_code": {
            "sql": (
                "SELECT d.name AS department_name, e.name AS employee_name, e.salary\n"
                "FROM Employees e\n"
                "JOIN Departments d ON e.department_id = d.id\n"
                "WHERE e.salary = (\n"
                "    SELECT MAX(e2.salary) FROM Employees e2 WHERE e2.department_id = e.department_id\n"
                ")\n"
                "ORDER BY department_name ASC, employee_name ASC;\n"
            ),
            "python": "-- Select SQL language for this database query problem\n",
            "javascript": "// Select SQL language for this database query problem\n",
            "typescript": "// Select SQL language for this database query problem\n",
            "java": "// Select SQL language for this database query problem\n",
            "cpp": "// Select SQL language for this database query problem\n",
            "c": "// Select SQL language for this database query problem\n",
            "csharp": "// Select SQL language for this database query problem\n",
            "go": "// Select SQL language for this database query problem\n",
            "php": "// Select SQL language for this database query problem\n",
        },
    },
]


def get_problem(problem_id: str) -> Optional[Dict[str, Any]]:
    for p in CODING_PROBLEMS:
        if p["id"] == problem_id:
            return p
    return None


def public_problem_view(problem: Dict[str, Any]) -> Dict[str, Any]:
    """Return problem payload with hidden test case details masked for frontend display."""
    all_cases = problem.get("test_cases") or []
    sample_cases = [c for c in all_cases if not c.get("hidden")]
    hidden_count = sum(1 for c in all_cases if c.get("hidden"))
    return {
        "id": problem["id"],
        "title": problem["title"],
        "category": problem["category"],
        "difficulty": problem["difficulty"],
        "statement": problem["statement"],
        "constraints": problem.get("constraints", []),
        "sample_input": problem.get("sample_input", ""),
        "sample_output": problem.get("sample_output", ""),
        "sample_test_cases": sample_cases,
        "hidden_test_count": hidden_count,
        "starter_code": problem.get("starter_code", {}),
    }


def select_problem_for_candidate(candidate: Any) -> Dict[str, Any]:
    """Select an appropriate problem & default language based on role, resume, and JD."""
    pos = (getattr(candidate, "position", None) or "Software Engineer").lower()
    resume_text = (getattr(candidate, "resume_text", None) or "").lower()
    resume_summary = (getattr(candidate, "resume_summary", None) or "").lower()
    combined = f"{pos} {resume_summary[:600]} {resume_text[:600]}"

    if any(k in pos for k in ("data analyst", "business intelligence", "sql", "database")):
        return get_problem("sql-top-earners-dept") or CODING_PROBLEMS[0]
    if any(k in pos for k in ("frontend", "react", "angular", "javascript")):
        return get_problem("valid-parentheses") or CODING_PROBLEMS[2]
    if any(k in pos for k in ("ai engineer", "machine learning", "data scientist", "backend")):
        return get_problem("longest-unique-substring") or CODING_PROBLEMS[1]
    if "dynamic" in combined or "senior" in pos:
        return get_problem("coin-change-dp") or CODING_PROBLEMS[3]
    return CODING_PROBLEMS[0]


def suggest_default_language(candidate: Any, problem: Dict[str, Any]) -> str:
    """Pick the most natural default language for the candidate & problem."""
    if problem["id"] == "sql-top-earners-dept":
        return "sql"
    pos = (getattr(candidate, "position", None) or "").lower()
    if "java" in pos and "javascript" not in pos:
        return "java"
    if "c++" in pos or "cpp" in pos:
        return "cpp"
    if "typescript" in pos or "angular" in pos:
        return "typescript"
    if "javascript" in pos or "react" in pos or "node" in pos or "frontend" in pos:
        return "javascript"
    if ".net" in pos or "c#" in pos:
        return "csharp"
    if "php" in pos:
        return "php"
    if "go" in pos or "golang" in pos:
        return "go"
    return "python"


def _has_user_entrypoint(language: str, code: str) -> bool:
    """Detect whether candidate wrote their own standalone main/entrypoint."""
    if language == "python":
        return bool(re.search(r'if\s+__name__\s*==\s*[\'"]__main__[\'"]', code))
    if language in ("javascript", "typescript"):
        return "process.stdin" in code or "fs.readFileSync" in code
    if language == "java":
        return "public static void main" in code
    if language in ("c", "cpp"):
        return bool(re.search(r'\bint\s+main\s*\(', code))
    if language == "csharp":
        return bool(re.search(r'\bstatic\s+(?:void|int)\s+Main\s*\(', code))
    if language == "go":
        return bool(re.search(r'\bfunc\s+main\s*\(', code))
    if language == "php":
        return "STDIN" in code or "fgets(" in code
    return False


def build_execution_source(
    problem: Dict[str, Any],
    language: str,
    user_code: str,
    stdin_input: str = "",
    is_hidden_sql: bool = False,
) -> str:
    """
    Build sandbox-ready source code for Judge0.
    - For SQL problems: prepends schema setup before candidate query.
    - For function-signature problems: wraps candidate function with a test driver
      unless the candidate already wrote a standalone main entrypoint.
    """
    if language == "sql":
        setup = problem.get("sql_hidden_setup") if is_hidden_sql else problem.get("sql_setup", "")
        cleaned = user_code.strip()
        if cleaned and not cleaned.endswith(";"):
            cleaned += ";"
        return f"{setup or ''}\n{cleaned}\n"

    if _has_user_entrypoint(language, user_code):
        return user_code

    pid = problem["id"]
    if pid == "two-sum-indices":
        return _wrap_two_sum(language, user_code)
    if pid == "longest-unique-substring":
        return _wrap_longest_substring(language, user_code)
    if pid == "valid-parentheses":
        return _wrap_valid_parentheses(language, user_code)
    if pid == "coin-change-dp":
        return _wrap_coin_change(language, user_code)
    return user_code


def _wrap_two_sum(lang: str, code: str) -> str:
    if lang == "python":
        return f"{code}\n\nimport sys, json\n_lines = [l.strip() for l in sys.stdin.read().splitlines() if l.strip()]\n_nums = json.loads(_lines[0])\n_target = int(_lines[1])\n_res = two_sum(_nums, _target)\nprint(json.dumps(_res, separators=(',', ':')))\n"
    if lang == "javascript":
        return f"{code}\n\nconst _fs = require('fs');\nconst _lines = _fs.readFileSync(0, 'utf8').trim().split(/\\r?\\n/);\nconst _nums = JSON.parse(_lines[0]);\nconst _target = parseInt(_lines[1], 10);\nconsole.log(JSON.stringify(twoSum(_nums, _target)));\n"
    if lang == "typescript":
        return f"declare function require(name: string): any;\n{code}\n\nconst _fs = require('fs');\nconst _lines = _fs.readFileSync(0, 'utf8').trim().split(/\\r?\\n/);\nconst _nums: number[] = JSON.parse(_lines[0]);\nconst _target: number = parseInt(_lines[1], 10);\nconsole.log(JSON.stringify(twoSum(_nums, _target)));\n"
    if lang == "java":
        return (
            "import java.util.*;\n\n"
            + code
            + "\npublic class Main {\n"
            "    public static void main(String[] args) {\n"
            "        Scanner sc = new Scanner(System.in);\n"
            "        String arrLine = sc.nextLine().trim().replaceAll(\"[\\\\[\\\\]\\\\s]\", \"\");\n"
            "        int target = Integer.parseInt(sc.nextLine().trim());\n"
            "        String[] parts = arrLine.isEmpty() ? new String[0] : arrLine.split(\",\");\n"
            "        int[] nums = new int[parts.length];\n"
            "        for (int i = 0; i < parts.length; i++) nums[i] = Integer.parseInt(parts[i]);\n"
            "        int[] res = new Solution().twoSum(nums, target);\n"
            "        System.out.println(Arrays.toString(res).replace(\" \", \"\"));\n"
            "    }\n"
            "}\n"
        )
    if lang == "cpp":
        return (
            "#include <iostream>\n#include <sstream>\n#include <vector>\n#include <string>\n"
            + code
            + "\nint main() {\n"
            "    std::string line, tline;\n"
            "    std::getline(std::cin, line); std::getline(std::cin, tline);\n"
            "    for (char& c : line) if (c=='['||c==']'||c==',') c=' ';\n"
            "    std::stringstream ss(line); std::vector<int> nums; int x;\n"
            "    while (ss >> x) nums.push_back(x);\n"
            "    int target = std::stoi(tline);\n"
            "    std::vector<int> res = twoSum(nums, target);\n"
            "    std::cout << \"[\";\n"
            "    for (size_t i = 0; i < res.size(); ++i) std::cout << (i ? \",\" : \"\") << res[i];\n"
            "    std::cout << \"]\\n\";\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "c":
        return (
            "#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n"
            + code
            + "\nint main() {\n"
            "    char line[4096]; int target = 0;\n"
            "    if (!fgets(line, sizeof(line), stdin)) return 1;\n"
            "    if (scanf(\"%d\", &target) != 1) return 1;\n"
            "    int nums[1024]; int n = 0;\n"
            "    char* p = line;\n"
            "    while (*p) {\n"
            "        if ((*p >= '0' && *p <= '9') || *p == '-') {\n"
            "            nums[n++] = (int)strtol(p, &p, 10);\n"
            "        } else { p++; }\n"
            "    }\n"
            "    int rsz = 0;\n"
            "    int* res = twoSum(nums, n, target, &rsz);\n"
            "    printf(\"[%d,%d]\\n\", rsz > 0 ? res[0] : -1, rsz > 1 ? res[1] : -1);\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "csharp":
        return (
            "using System;\nusing System.Collections.Generic;\nusing System.Linq;\n\n"
            + code
            + "\nclass Program {\n"
            "    static void Main() {\n"
            "        string l1 = Console.ReadLine().Trim().Trim('[', ']');\n"
            "        int target = int.Parse(Console.ReadLine().Trim());\n"
            "        int[] nums = string.IsNullOrWhiteSpace(l1) ? new int[0] : l1.Split(',').Select(s => int.Parse(s.Trim())).ToArray();\n"
            "        int[] res = new Solution().TwoSum(nums, target);\n"
            "        Console.WriteLine(\"[\" + string.Join(\",\", res) + \"]\");\n"
            "    }\n"
            "}\n"
        )
    if lang == "go":
        stripped = re.sub(r"^\s*package\s+\w+\s*", "", code)
        return (
            "package main\n\nimport (\n\t\"bufio\"\n\t\"encoding/json\"\n\t\"fmt\"\n\t\"os\"\n\t\"strconv\"\n\t\"strings\"\n)\n\n"
            + stripped
            + "\nfunc main() {\n"
            "\tsc := bufio.NewScanner(os.Stdin)\n"
            "\tsc.Scan(); l1 := strings.TrimSpace(sc.Text())\n"
            "\tsc.Scan(); l2 := strings.TrimSpace(sc.Text())\n"
            "\tvar nums []int\n"
            "\t_ = json.Unmarshal([]byte(l1), &nums)\n"
            "\ttarget, _ := strconv.Atoi(l2)\n"
            "\tres := twoSum(nums, target)\n"
            "\tb, _ := json.Marshal(res)\n"
            "\tfmt.Println(string(b))\n"
            "}\n"
        )
    if lang == "php":
        stripped = code.replace("<?php", "").replace("?>", "")
        return (
            "<?php\n"
            + stripped
            + "\n$_lines = array_values(array_filter(array_map('trim', explode(\"\\n\", trim(stream_get_contents(STDIN)))), fn($v) => $v !== ''));\n"
            "$_nums = json_decode($_lines[0], true);\n"
            "$_target = intval($_lines[1]);\n"
            "echo json_encode(twoSum($_nums, $_target)) . PHP_EOL;\n"
        )
    return code


def _wrap_longest_substring(lang: str, code: str) -> str:
    if lang == "python":
        return f"{code}\n\nimport sys\n_s = sys.stdin.read().rstrip('\\r\\n')\nprint(length_of_longest_substring(_s))\n"
    if lang == "javascript":
        return f"{code}\n\nconst _fs = require('fs');\nconst _s = _fs.readFileSync(0, 'utf8').replace(/\\r?\\n$/, '');\nconsole.log(lengthOfLongestSubstring(_s));\n"
    if lang == "typescript":
        return f"declare function require(name: string): any;\n{code}\n\nconst _fs = require('fs');\nconst _s: string = _fs.readFileSync(0, 'utf8').replace(/\\r?\\n$/, '');\nconsole.log(lengthOfLongestSubstring(_s));\n"
    if lang == "java":
        return (
            "import java.util.*;\n\n"
            + code
            + "\npublic class Main {\n"
            "    public static void main(String[] args) {\n"
            "        Scanner sc = new Scanner(System.in);\n"
            "        String s = sc.hasNextLine() ? sc.nextLine() : \"\";\n"
            "        System.out.println(new Solution().lengthOfLongestSubstring(s));\n"
            "    }\n"
            "}\n"
        )
    if lang == "cpp":
        return (
            "#include <iostream>\n#include <string>\n"
            + code
            + "\nint main() {\n"
            "    std::string s;\n"
            "    std::getline(std::cin, s);\n"
            "    std::cout << lengthOfLongestSubstring(s) << \"\\n\";\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "c":
        return (
            "#include <stdio.h>\n#include <string.h>\n"
            + code
            + "\nint main() {\n"
            "    char s[4096] = {0};\n"
            "    if (fgets(s, sizeof(s), stdin)) { s[strcspn(s, \"\\r\\n\")] = 0; }\n"
            "    printf(\"%d\\n\", lengthOfLongestSubstring(s));\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "csharp":
        return (
            "using System;\nusing System.Collections.Generic;\n\n"
            + code
            + "\nclass Program {\n"
            "    static void Main() {\n"
            "        string s = Console.ReadLine() ?? \"\";\n"
            "        Console.WriteLine(new Solution().LengthOfLongestSubstring(s));\n"
            "    }\n"
            "}\n"
        )
    if lang == "go":
        stripped = re.sub(r"^\s*package\s+\w+\s*", "", code)
        return (
            "package main\n\nimport (\n\t\"bufio\"\n\t\"fmt\"\n\t\"os\"\n)\n\n"
            + stripped
            + "\nfunc main() {\n"
            "\tsc := bufio.NewScanner(os.Stdin)\n"
            "\ts := \"\"\n"
            "\tif sc.Scan() { s = sc.Text() }\n"
            "\tfmt.Println(lengthOfLongestSubstring(s))\n"
            "}\n"
        )
    if lang == "php":
        stripped = code.replace("<?php", "").replace("?>", "")
        return (
            "<?php\n"
            + stripped
            + "\n$_s = rtrim(stream_get_contents(STDIN), \"\\r\\n\");\n"
            "echo lengthOfLongestSubstring($_s) . PHP_EOL;\n"
        )
    return code


def _wrap_valid_parentheses(lang: str, code: str) -> str:
    if lang == "python":
        return f"{code}\n\nimport sys\n_s = sys.stdin.read().strip()\nprint('true' if is_valid(_s) else 'false')\n"
    if lang == "javascript":
        return f"{code}\n\nconst _fs = require('fs');\nconst _s = _fs.readFileSync(0, 'utf8').trim();\nconsole.log(isValid(_s) ? 'true' : 'false');\n"
    if lang == "typescript":
        return f"declare function require(name: string): any;\n{code}\n\nconst _fs = require('fs');\nconst _s: string = _fs.readFileSync(0, 'utf8').trim();\nconsole.log(isValid(_s) ? 'true' : 'false');\n"
    if lang == "java":
        return (
            "import java.util.*;\n\n"
            + code
            + "\npublic class Main {\n"
            "    public static void main(String[] args) {\n"
            "        Scanner sc = new Scanner(System.in);\n"
            "        String s = sc.hasNextLine() ? sc.nextLine().trim() : \"\";\n"
            "        System.out.println(new Solution().isValid(s) ? \"true\" : \"false\");\n"
            "    }\n"
            "}\n"
        )
    if lang == "cpp":
        return (
            "#include <iostream>\n#include <string>\n"
            + code
            + "\nint main() {\n"
            "    std::string s; std::getline(std::cin, s);\n"
            "    std::cout << (isValid(s) ? \"true\" : \"false\") << \"\\n\";\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "c":
        return (
            "#include <stdio.h>\n#include <stdbool.h>\n#include <string.h>\n"
            + code
            + "\nint main() {\n"
            "    char s[4096] = {0};\n"
            "    if (fgets(s, sizeof(s), stdin)) { s[strcspn(s, \"\\r\\n\")] = 0; }\n"
            "    printf(\"%s\\n\", isValid(s) ? \"true\" : \"false\");\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "csharp":
        return (
            "using System;\nusing System.Collections.Generic;\n\n"
            + code
            + "\nclass Program {\n"
            "    static void Main() {\n"
            "        string s = (Console.ReadLine() ?? \"\").Trim();\n"
            "        Console.WriteLine(new Solution().IsValid(s) ? \"true\" : \"false\");\n"
            "    }\n"
            "}\n"
        )
    if lang == "go":
        stripped = re.sub(r"^\s*package\s+\w+\s*", "", code)
        return (
            "package main\n\nimport (\n\t\"bufio\"\n\t\"fmt\"\n\t\"os\"\n\t\"strings\"\n)\n\n"
            + stripped
            + "\nfunc main() {\n"
            "\tsc := bufio.NewScanner(os.Stdin)\n"
            "\ts := \"\"\n"
            "\tif sc.Scan() { s = strings.TrimSpace(sc.Text()) }\n"
            "\tfmt.Println(isValid(s))\n"
            "}\n"
        )
    if lang == "php":
        stripped = code.replace("<?php", "").replace("?>", "")
        return (
            "<?php\n"
            + stripped
            + "\n$_s = trim(stream_get_contents(STDIN));\n"
            "echo (isValid($_s) ? 'true' : 'false') . PHP_EOL;\n"
        )
    return code


def _wrap_coin_change(lang: str, code: str) -> str:
    if lang == "python":
        return f"{code}\n\nimport sys, json\n_lines = [l.strip() for l in sys.stdin.read().splitlines() if l.strip()]\n_coins = json.loads(_lines[0])\n_amount = int(_lines[1])\nprint(coin_change(_coins, _amount))\n"
    if lang == "javascript":
        return f"{code}\n\nconst _fs = require('fs');\nconst _lines = _fs.readFileSync(0, 'utf8').trim().split(/\\r?\\n/);\nconsole.log(coinChange(JSON.parse(_lines[0]), parseInt(_lines[1], 10)));\n"
    if lang == "typescript":
        return f"declare function require(name: string): any;\n{code}\n\nconst _fs = require('fs');\nconst _lines = _fs.readFileSync(0, 'utf8').trim().split(/\\r?\\n/);\nconsole.log(coinChange(JSON.parse(_lines[0]), parseInt(_lines[1], 10)));\n"
    if lang == "java":
        return (
            "import java.util.*;\n\n"
            + code
            + "\npublic class Main {\n"
            "    public static void main(String[] args) {\n"
            "        Scanner sc = new Scanner(System.in);\n"
            "        String arrLine = sc.nextLine().trim().replaceAll(\"[\\\\[\\\\]\\\\s]\", \"\");\n"
            "        int amount = Integer.parseInt(sc.nextLine().trim());\n"
            "        String[] parts = arrLine.isEmpty() ? new String[0] : arrLine.split(\",\");\n"
            "        int[] coins = new int[parts.length];\n"
            "        for (int i = 0; i < parts.length; i++) coins[i] = Integer.parseInt(parts[i]);\n"
            "        System.out.println(new Solution().coinChange(coins, amount));\n"
            "    }\n"
            "}\n"
        )
    if lang == "cpp":
        return (
            "#include <iostream>\n#include <sstream>\n#include <vector>\n#include <string>\n"
            + code
            + "\nint main() {\n"
            "    std::string line, aline;\n"
            "    std::getline(std::cin, line); std::getline(std::cin, aline);\n"
            "    for (char& c : line) if (c=='['||c==']'||c==',') c=' ';\n"
            "    std::stringstream ss(line); std::vector<int> coins; int x;\n"
            "    while (ss >> x) coins.push_back(x);\n"
            "    std::cout << coinChange(coins, std::stoi(aline)) << \"\\n\";\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "c":
        return (
            "#include <stdio.h>\n#include <stdlib.h>\n"
            + code
            + "\nint main() {\n"
            "    char line[4096]; int amount = 0;\n"
            "    if (!fgets(line, sizeof(line), stdin)) return 1;\n"
            "    if (scanf(\"%d\", &amount) != 1) return 1;\n"
            "    int coins[128]; int n = 0;\n"
            "    char* p = line;\n"
            "    while (*p) {\n"
            "        if ((*p >= '0' && *p <= '9') || *p == '-') coins[n++] = (int)strtol(p, &p, 10);\n"
            "        else p++;\n"
            "    }\n"
            "    printf(\"%d\\n\", coinChange(coins, n, amount));\n"
            "    return 0;\n"
            "}\n"
        )
    if lang == "csharp":
        return (
            "using System;\nusing System.Linq;\n\n"
            + code
            + "\nclass Program {\n"
            "    static void Main() {\n"
            "        string l1 = Console.ReadLine().Trim().Trim('[', ']');\n"
            "        int amount = int.Parse(Console.ReadLine().Trim());\n"
            "        int[] coins = string.IsNullOrWhiteSpace(l1) ? new int[0] : l1.Split(',').Select(s => int.Parse(s.Trim())).ToArray();\n"
            "        Console.WriteLine(new Solution().CoinChange(coins, amount));\n"
            "    }\n"
            "}\n"
        )
    if lang == "go":
        stripped = re.sub(r"^\s*package\s+\w+\s*", "", code)
        return (
            "package main\n\nimport (\n\t\"bufio\"\n\t\"encoding/json\"\n\t\"fmt\"\n\t\"os\"\n\t\"strconv\"\n\t\"strings\"\n)\n\n"
            + stripped
            + "\nfunc main() {\n"
            "\tsc := bufio.NewScanner(os.Stdin)\n"
            "\tsc.Scan(); l1 := strings.TrimSpace(sc.Text())\n"
            "\tsc.Scan(); l2 := strings.TrimSpace(sc.Text())\n"
            "\tvar coins []int\n"
            "\t_ = json.Unmarshal([]byte(l1), &coins)\n"
            "\tamount, _ := strconv.Atoi(l2)\n"
            "\tfmt.Println(coinChange(coins, amount))\n"
            "}\n"
        )
    if lang == "php":
        stripped = code.replace("<?php", "").replace("?>", "")
        return (
            "<?php\n"
            + stripped
            + "\n$_lines = array_values(array_filter(array_map('trim', explode(\"\\n\", trim(stream_get_contents(STDIN)))), fn($v) => $v !== ''));\n"
            "echo coinChange(json_decode($_lines[0], true), intval($_lines[1])) . PHP_EOL;\n"
        )
    return code

"""
Comprehensive E2E & Regression Test Suite for Integrated Live Coding Round.
Tests real Judge0 CE execution across languages, error handling, idempotency,
refresh recovery, Ananya continuation, report/PDF generation, and feature flag safety.
"""

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

_TEMP_DB = Path(tempfile.gettempdir()) / "ashvance_test_coding_e2e.db"
os.environ["GEMINI_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEMP_DB.as_posix()}"

import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.database as _db_mod  # noqa: E402
from app.config import settings  # noqa: E402

settings.GEMINI_API_KEY = ""
settings.OPENAI_API_KEY = ""
settings.MAIL_USERNAME = ""
settings.MAIL_PASSWORD = ""
settings.DATABASE_URL = "sqlite+aiosqlite:///:memory:"

_mem_engine = create_async_engine(
    "sqlite+aiosqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
_db_mod.engine = _mem_engine
_db_mod.AsyncSessionLocal = async_sessionmaker(_mem_engine, class_=AsyncSession, expire_on_commit=False)

from app.database import create_tables  # noqa: E402
from app.main import app  # noqa: E402
from app.models.candidate import Candidate  # noqa: E402
from app.models.interview import Interview  # noqa: E402
from app.models.platform import CodingSubmission  # noqa: E402


class TestCodingRoundE2E(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await create_tables()

    async def _create_verified_candidate(self, name="Test Coder", position="Software Engineer") -> int:
        async with _db_mod.AsyncSessionLocal() as db:
            cand = Candidate(
                name=name,
                mobile="+919876543210",
                email=f"{name.lower().replace(' ', '.')}@example.com",
                position=position,
                resume_path="dummy_resume.pdf",
                resume_text="Python, Java, React, FastAPI, SQL",
                is_verified=True,
                status="IN_PROGRESS",
                current_stage="problem_solving",
                secure_token=f"tok-{name.lower().replace(' ', '-')}-{os.urandom(4).hex()}",
            )
            db.add(cand)
            await db.commit()
            await db.refresh(cand)
            # Seed 8 answered questions so next stage is 'coding'
            for i in range(1, 9):
                db.add(
                    Interview(
                        candidate_id=cand.id,
                        question_order=i,
                        question_type="technical",
                        stage="core_technical" if i < 8 else "problem_solving",
                        question=f"Prior technical question #{i}",
                        answer=f"Detailed candidate answer #{i} covering architecture and trade-offs.",
                        technical_score=8.0,
                        clarity_score=8.0,
                        depth_score=7.5,
                        communication_score=8.0,
                        feedback="Good technical depth.",
                    )
                )
            await db.commit()
            return cand.id

    async def test_01_all_10_languages_and_python_java_execution(self):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            prob_res = await client.get("/api/coding/problems")
            self.assertEqual(prob_res.status_code, 200)
            langs = set(prob_res.json()["supported_languages"])
            expected_10 = {"python", "java", "c", "cpp", "javascript", "typescript", "csharp", "go", "php", "sql"}
            self.assertEqual(langs, expected_10)

            # Scenario 1: Python valid Two Sum
            py_code = (
                "def two_sum(nums, target):\n"
                "    seen = {}\n"
                "    for i, n in enumerate(nums):\n"
                "        if target - n in seen:\n"
                "            return [seen[target - n], i]\n"
                "        seen[n] = i\n"
            )
            py_run = await client.post(
                "/api/coding/run",
                json={"problem_id": "two-sum-indices", "language": "python", "source_code": py_code},
            )
            self.assertEqual(py_run.status_code, 200)
            py_data = py_run.json()
            self.assertTrue(py_data["sandbox_available"])
            self.assertEqual(py_data["passed_cases"], py_data["total_cases"])
            self.assertEqual(py_data["status"], "accepted")

            # Scenario 2: Java valid Two Sum
            java_code = (
                "class Solution {\n"
                "    public int[] twoSum(int[] nums, int target) {\n"
                "        java.util.Map<Integer, Integer> map = new java.util.HashMap<>();\n"
                "        for (int i = 0; i < nums.length; i++) {\n"
                "            int comp = target - nums[i];\n"
                "            if (map.containsKey(comp)) return new int[]{map.get(comp), i};\n"
                "            map.put(nums[i], i);\n"
                "        }\n"
                "        return new int[]{};\n"
                "    }\n"
                "}\n"
            )
            java_run = await client.post(
                "/api/coding/run",
                json={"problem_id": "two-sum-indices", "language": "java", "source_code": java_code},
            )
            self.assertEqual(java_run.status_code, 200)
            self.assertTrue(java_run.json()["sandbox_available"])
            self.assertEqual(java_run.json()["passed_cases"], java_run.json()["total_cases"])

    async def test_02_compile_error_wrong_answer_empty_and_idempotent_submit(self):
        cand_id = await self._create_verified_candidate("Edge Tester")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # Start coding round & test draft refresh recovery
            start_res = await client.post("/api/coding/start", json={"candidate_id": cand_id})
            self.assertEqual(start_res.status_code, 200)
            self.assertTrue(start_res.json()["active"])
            problem_id = start_res.json()["problem"]["id"]

            # Scenario 7: Change language & save draft -> simulate page refresh via /state
            draft_res = await client.post(
                "/api/coding/draft",
                json={
                    "candidate_id": cand_id,
                    "problem_id": problem_id,
                    "language": "javascript",
                    "source_code": "function twoSum(nums, target) { return [0, 1]; }",
                },
            )
            self.assertEqual(draft_res.status_code, 200)
            self.assertTrue(draft_res.json()["saved"])

            state_res = await client.get(f"/api/coding/state?candidate_id={cand_id}")
            self.assertEqual(state_res.status_code, 200)
            self.assertEqual(state_res.json()["active_round"]["language"], "javascript")

            # Scenario 3: Compilation error on Java run
            err_run = await client.post(
                "/api/coding/run",
                json={
                    "candidate_id": cand_id,
                    "problem_id": problem_id,
                    "language": "java",
                    "source_code": "class Solution { broken syntax ;;; }",
                },
            )
            self.assertEqual(err_run.status_code, 200)
            self.assertEqual(err_run.json()["status"], "compilation_error")
            self.assertTrue(bool(err_run.json()["compile_error"]))

            # Scenario 8: Empty code submission rejected
            empty_sub = await client.post(
                "/api/coding/submit",
                json={"candidate_id": cand_id, "problem_id": problem_id, "language": "python", "source_code": "   \n  "},
            )
            self.assertEqual(empty_sub.status_code, 400)

            # Scenario 4 & 9: Wrong / partial answer submitted & double-click idempotency
            wrong_code = "def two_sum(nums, target):\n    return [0, 1]\n"
            idem_key = "idem-edge-123"
            sub1 = await client.post(
                "/api/coding/submit",
                json={
                    "candidate_id": cand_id,
                    "problem_id": problem_id,
                    "language": "python",
                    "source_code": wrong_code,
                    "idempotency_key": idem_key,
                },
            )
            self.assertEqual(sub1.status_code, 200)
            d1 = sub1.json()
            self.assertFalse(d1["already_submitted"])
            self.assertTrue(d1["locked"])
            self.assertLess(d1["passed_cases"], d1["total_cases"])
            self.assertLessEqual(d1["score"], 80.0)

            # Double-click repeat with same idempotency_key
            sub2 = await client.post(
                "/api/coding/submit",
                json={
                    "candidate_id": cand_id,
                    "problem_id": problem_id,
                    "language": "python",
                    "source_code": wrong_code,
                    "idempotency_key": idem_key,
                },
            )
            self.assertEqual(sub2.status_code, 200)
            self.assertTrue(sub2.json()["already_submitted"])
            self.assertEqual(sub2.json()["submission_id"], d1["submission_id"])

            # Locked editor blocks further runs
            locked_run = await client.post(
                "/api/coding/run",
                json={"candidate_id": cand_id, "problem_id": problem_id, "language": "python", "source_code": wrong_code},
            )
            self.assertEqual(locked_run.status_code, 409)

    async def test_03_full_interview_coding_continuation_and_pdf_report(self):
        cand_id = await self._create_verified_candidate("Full Flow Candidate")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # Start coding round with a coding Interview row
            async with _db_mod.AsyncSessionLocal() as db:
                db.add(
                    Interview(
                        candidate_id=cand_id,
                        question_order=9,
                        question_type="coding",
                        stage="coding",
                        question="Now let's solve Two Sum Indices in the coding editor.",
                    )
                )
                await db.commit()

            start_res = await client.post("/api/coding/start", json={"candidate_id": cand_id, "question_order": 9})
            self.assertEqual(start_res.status_code, 200)
            pid = start_res.json()["problem"]["id"]

            py_code = (
                "def two_sum(nums, target):\n"
                "    seen = {}\n"
                "    for i, n in enumerate(nums):\n"
                "        if target - n in seen:\n"
                "            return [seen[target - n], i]\n"
                "        seen[n] = i\n"
            )
            sub_res = await client.post(
                "/api/coding/submit",
                json={"candidate_id": cand_id, "problem_id": pid, "language": "python", "source_code": py_code},
            )
            self.assertEqual(sub_res.status_code, 200)
            sub_data = sub_res.json()
            self.assertEqual(sub_data["passed_cases"], sub_data["total_cases"])
            self.assertGreaterEqual(sub_data["score"], 80.0)

            # Verify Interview row 9 was updated without resetting history
            async with _db_mod.AsyncSessionLocal() as db:
                rows = (await db.execute(select(Interview).where(Interview.candidate_id == cand_id).order_by(Interview.question_order))).scalars().all()
                self.assertEqual(len(rows), 9)
                self.assertIsNotNone(rows[-1].answer)
                self.assertIn("PYTHON", rows[-1].answer)

            # Scenario 13: Final Scorecard + PDF generation includes Coding & Problem-Solving section
            rep_res = await client.get(f"/api/reports/{cand_id}")
            self.assertEqual(rep_res.status_code, 200)
            rep = rep_res.json()
            self.assertIn("coding_evaluations", rep)
            self.assertEqual(len(rep["coding_evaluations"]), 1)
            self.assertEqual(rep["coding_evaluations"][0]["problem_id"], pid)
            self.assertEqual(rep["coding_evaluations"][0]["passed_cases"], sub_data["total_cases"])

            pdf_res = await client.get(f"/api/reports/{cand_id}/pdf")
            self.assertEqual(pdf_res.status_code, 200)
            self.assertTrue(pdf_res.content.startswith(b"%PDF-"))
            self.assertGreater(len(pdf_res.content), 2000)

    async def test_04_offline_sandbox_never_fakes_passes_and_feature_flag(self):
        # Scenario 11: Unreachable sandbox returns sandbox_available=False, passed_cases=0
        with patch.object(settings, "JUDGE0_API_URL", "http://127.0.0.1:1"):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                res = await client.post(
                    "/api/coding/run",
                    json={"problem_id": "two-sum-indices", "language": "python", "source_code": "def two_sum(n,t): return [0,1]"},
                )
                self.assertEqual(res.status_code, 200)
                body = res.json()
                self.assertFalse(body["sandbox_available"])
                self.assertEqual(body["passed_cases"], 0)
                self.assertEqual(body["execution_mode"], "sandbox_unavailable")

        # Non-coding role & feature flag skip check
        from app.services.question_gen import _determine_stage

        class _Dummy:
            answer = "ok"

        hist = [_Dummy() for _ in range(8)]
        self.assertEqual(_determine_stage(hist, is_coding_role=True, enable_coding=True)[0], "coding")
        self.assertEqual(_determine_stage(hist, is_coding_role=False, enable_coding=True)[0], "debugging")
        self.assertEqual(_determine_stage(hist, is_coding_role=True, enable_coding=False)[0], "debugging")

    async def test_05_ananya_coding_activation_bootstrap_and_continuation(self):
        cand_id = await self._create_verified_candidate("Ananya Continuation Candidate")

        async def _fake_stream(system_prompt: str, user_message: str, **_kwargs):
            if "entering the live coding round" in system_prompt.lower():
                yield "Now let's move to a practical coding exercise for Two Sum Indices. Pick your language in the editor."
            elif "just completed the live coding round" in system_prompt.lower():
                yield "Your Python solution passed all test cases. What is the time complexity of using a dictionary there?"
            else:
                yield "Can you tell me about your experience?"

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            with patch("app.routers.avatar.has_real_llm_key", return_value=True), patch(
                "app.routers.avatar.stream_ananya_tokens", side_effect=_fake_stream
            ):
                # 1. Trigger entering coding stage via Ananya chat completions (8 answered -> coding)
                enter_res = await client.post(
                    "/api/interview/chat/completions",
                    json={
                        "candidate_id": cand_id,
                        "stream": False,
                        "answer_text": "I would add caching and read replicas to reduce latency.",
                    },
                )
                self.assertEqual(enter_res.status_code, 200)
                meta = enter_res.json()["ashvance_meta"]
                self.assertEqual(meta["stage"], "coding")
                self.assertIsNotNone(meta["coding_round"])
                self.assertTrue(meta["coding_round"]["active"])
                pid = meta["coding_round"]["problem"]["id"]

                # 2. Verify refresh bootstrap restores active coding_round
                boot_res = await client.post("/api/avatar/bootstrap", json={"candidate_id": cand_id})
                self.assertEqual(boot_res.status_code, 200)
                self.assertIsNotNone(boot_res.json()["coding_round"])
                self.assertTrue(boot_res.json()["coding_round"]["active"])

                # 3. Submit coding solution (Done & Submit)
                py_code = (
                    "def two_sum(nums, target):\n"
                    "    seen = {}\n"
                    "    for i, n in enumerate(nums):\n"
                    "        if target - n in seen:\n"
                    "            return [seen[target - n], i]\n"
                    "        seen[n] = i\n"
                )
                sub_res = await client.post(
                    "/api/coding/submit",
                    json={"candidate_id": cand_id, "problem_id": pid, "language": "python", "source_code": py_code},
                )
                self.assertEqual(sub_res.status_code, 200)
                sub_id = sub_res.json()["submission_id"]

                # 4. Trigger Ananya continuation after Done & Submit
                cont_res = await client.post(
                    "/api/interview/chat/completions",
                    json={
                        "candidate_id": cand_id,
                        "stream": False,
                        "coding_completed": True,
                        "coding_submission_id": sub_id,
                    },
                )
                self.assertEqual(cont_res.status_code, 200)
                cont_meta = cont_res.json()["ashvance_meta"]
                self.assertEqual(cont_meta["stage"], "debugging")
                self.assertIn("time complexity", cont_meta["spoken_text"].lower())

    async def test_06_multi_language_judge0_execution(self):
        # Verify JS, TS, C++, Go, PHP, SQL all execute cleanly in Judge0 CE
        solutions = [
            (
                "two-sum-indices",
                "javascript",
                "function twoSum(nums, target) { const m = new Map(); for (let i=0;i<nums.length;i++){ if (m.has(target-nums[i])) return [m.get(target-nums[i]), i]; m.set(nums[i], i);} return []; }",
            ),
            (
                "two-sum-indices",
                "typescript",
                "function twoSum(nums: number[], target: number): number[] { const m: { [k: number]: number } = {}; for (let i=0;i<nums.length;i++){ const c = target - nums[i]; if (m[c] !== undefined) return [m[c], i]; m[nums[i]] = i; } return []; }",
            ),
            (
                "two-sum-indices",
                "cpp",
                "#include <vector>\n#include <unordered_map>\nusing namespace std;\nvector<int> twoSum(vector<int>& nums, int target) { unordered_map<int,int> m; for(int i=0;i<(int)nums.size();i++){ int c=target-nums[i]; if(m.count(c)) return {m[c],i}; m[nums[i]]=i; } return {}; }",
            ),
            (
                "two-sum-indices",
                "c",
                "#include <stdlib.h>\nint* twoSum(const int* nums, int numsSize, int target, int* returnSize) { *returnSize = 2; int* r = (int*)malloc(8); for(int i=0;i<numsSize;i++) for(int j=i+1;j<numsSize;j++) if(nums[i]+nums[j]==target){r[0]=i;r[1]=j;return r;} return r; }",
            ),
            (
                "two-sum-indices",
                "csharp",
                "using System.Collections.Generic;\npublic class Solution { public int[] TwoSum(int[] nums, int target) { var m = new Dictionary<int,int>(); for(int i=0;i<nums.Length;i++){ int c=target-nums[i]; if(m.ContainsKey(c)) return new int[]{m[c],i}; m[nums[i]]=i; } return new int[0]; } }",
            ),
            (
                "two-sum-indices",
                "go",
                "func twoSum(nums []int, target int) []int { m := map[int]int{}; for i, v := range nums { if j, ok := m[target-v]; ok { return []int{j, i} }; m[v] = i }; return []int{} }",
            ),
            (
                "two-sum-indices",
                "php",
                "<?php function twoSum($nums, $target) { $m = []; foreach ($nums as $i => $v) { if (isset($m[$target - $v])) return [$m[$target - $v], $i]; $m[$v] = $i; } return []; }",
            ),
            (
                "sql-top-earners-dept",
                "sql",
                "SELECT d.name AS department_name, e.name AS employee_name, e.salary FROM Employees e JOIN Departments d ON e.department_id = d.id WHERE e.salary = (SELECT MAX(e2.salary) FROM Employees e2 WHERE e2.department_id = e.department_id) ORDER BY department_name ASC, employee_name ASC;",
            ),
        ]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            for pid, lang, code in solutions:
                res = await client.post(
                    "/api/coding/run",
                    json={"problem_id": pid, "language": lang, "source_code": code},
                )
                self.assertEqual(res.status_code, 200, f"{lang} failed HTTP")
                data = res.json()
                self.assertTrue(data["sandbox_available"], f"{lang} sandbox unavailable: {data}")
                self.assertEqual(data["passed_cases"], data["total_cases"], f"{lang} failed cases: {data}")


if __name__ == "__main__":
    unittest.main()

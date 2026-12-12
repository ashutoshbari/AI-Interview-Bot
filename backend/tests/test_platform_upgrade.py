"""
Automated QA Suite for ASHVANCE TECH – Smart Interview AI Upgrade (Module 20).
Uses Python standard-library unittest + httpx.ASGITransport on a single event loop
with a temp-directory SQLite database (outside OneDrive sync locks).
"""

import os
import sys
import tempfile
import unittest
from pathlib import Path

_TEMP_DB = Path(tempfile.gettempdir()) / "ashvance_test_upgrade.db"
os.environ["GEMINI_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEMP_DB.as_posix()}"

import httpx

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.database as _db_mod  # noqa: E402
from app.config import settings  # noqa: E402

settings.GEMINI_API_KEY = ""
settings.OPENAI_API_KEY = ""
settings.DATABASE_URL = "sqlite+aiosqlite:///:memory:"

# Use pure in-memory SQLite with StaticPool so tests never touch OneDrive disk files
_mem_engine = create_async_engine(
    "sqlite+aiosqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
_db_mod.engine = _mem_engine
_db_mod.AsyncSessionLocal = async_sessionmaker(_mem_engine, class_=AsyncSession, expire_on_commit=False)

from app.database import create_tables  # noqa: E402
from app.main import app  # noqa: E402
from app.services.report_gen import generate_final_report, get_performance_band  # noqa: E402
from app.utils.auth import create_access_token  # noqa: E402
from app.utils.pdf_export import generate_pdf_report  # noqa: E402


class TestPlatformUpgrade(unittest.IsolatedAsyncioTestCase):
    async def test_end_to_end_platform_suite(self):
        await create_tables()
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # 1. Job Positions (60+ roles + autocomplete)
            res = await client.get("/api/positions")
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertGreaterEqual(data["total"], 60)
            self.assertGreaterEqual(len(data["categories"]), 5)

            search_res = await client.get("/api/positions?q=Python")
            self.assertEqual(search_res.status_code, 200)
            titles = [p["title"] for p in search_res.json()["positions"]]
            self.assertIn("Python Developer", titles)

            # 2. Admin RBAC (401 unauth, 403 wrong role, 200 admin)
            unauth = await client.get("/api/admin/candidates")
            self.assertEqual(unauth.status_code, 401)

            wrong_role = create_access_token({"sub": "user", "email": "other@example.com", "role": "candidate"})
            forb = await client.get("/api/admin/candidates", headers={"Authorization": f"Bearer {wrong_role}"})
            self.assertEqual(forb.status_code, 403)

            admin_tok = create_access_token({"sub": "admin", "email": "ashutoshbariofficial@gmail.com", "role": "admin"})
            ok = await client.get("/api/admin/candidates", headers={"Authorization": f"Bearer {admin_tok}"})
            self.assertEqual(ok.status_code, 200)

            analytics = await client.get("/api/admin/analytics", headers={"Authorization": f"Bearer {admin_tok}"})
            self.assertEqual(analytics.status_code, 200)
            self.assertIn("total_candidates", analytics.json())

            # 3. Coding Engine & Sandbox Safety
            c_res = await client.get("/api/coding/problems")
            self.assertEqual(c_res.status_code, 200)
            c_data = c_res.json()
            self.assertTrue({"python", "java", "c", "cpp", "javascript", "sql"}.issubset(set(c_data["supported_languages"])))
            self.assertGreaterEqual(len(c_data["problems"]), 4)

            run_res = await client.post(
                "/api/coding/run",
                json={
                    "problem_id": "two-sum-indices",
                    "language": "python",
                    "source_code": "def two_sum(nums, target):\n    return [0, 1]",
                },
            )
            self.assertEqual(run_res.status_code, 200)
            self.assertIn(run_res.json()["execution_mode"], ("ai_static_review", "remote_sandbox"))

            # 4. Preparation Portal
            prep_res = await client.get("/api/preparation/position/python-developer")
            self.assertEqual(prep_res.status_code, 200)
            prep_data = prep_res.json()
            self.assertEqual(prep_data["position"]["title"], "Python Developer")
            self.assertGreaterEqual(len(prep_data["modules"]), 4)
            self.assertGreaterEqual(len(prep_data["mcqs"]), 2)

            # 5. Proctoring Disclosure
            proc_res = await client.get("/api/proctoring/disclosure")
            self.assertEqual(proc_res.status_code, 200)
            proc_data = proc_res.json()
            self.assertEqual(proc_data["retention_days"], 30)
            self.assertIn("no_facial_recognition", proc_data)

            # 6. 7-Category Evaluation & 8-Section PDF
            records = [
                {
                    "question_order": 1,
                    "question_type": "project_deep_dive",
                    "question": "Explain your YOLOv8 vehicle detection project.",
                    "answer": "I built a real-time detector with YOLOv8n and Docker.",
                    "technical_score": 8.0,
                    "clarity_score": 8.0,
                    "depth_score": 7.5,
                    "communication_score": 8.5,
                    "feedback": "Clear explanation of model choice.",
                }
            ]
            report = await generate_final_report("Test Candidate", "AI Engineer", records)
            self.assertGreaterEqual(report["overall_score"], 0)
            self.assertEqual(report["performance_band"], get_performance_band(report["overall_score"]))
            self.assertEqual(len(report["category_scores"]), 7)

            pdf_bytes = generate_pdf_report("Test Candidate", "AI Engineer", report, records)
            self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
            self.assertGreater(len(pdf_bytes), 1500)


if __name__ == "__main__":
    unittest.main()

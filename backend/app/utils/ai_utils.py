import logging
import asyncio
import json
from typing import Any, Callable, Dict
from datetime import datetime, timedelta
import httpx

import google.generativeai as genai
from app.config import settings

logger = logging.getLogger(__name__)


# ── Compatibility wrappers ─────────────────────────────────────────────────────

class _Message:
    def __init__(self, content: str):
        self.content = content

class _Choice:
    def __init__(self, content_str: str):
        self.message = _Message(content_str)

class _ResponseWrapper:
    """Mimics OpenAI response .choices[0].message.content for drop-in compat."""
    def __init__(self, parsed_json: dict):
        self.choices = [_Choice(json.dumps(parsed_json))]


# ── MockProvider ───────────────────────────────────────────────────────────────

class MockProvider:
    """
    Fully deterministic mock AI provider. Pattern-matching is done against
    known keywords in the *combined* prompt text so it works regardless of
    which field (system/user) the keyword appears in.
    """

    async def generate_json(
        self, system_prompt: str, user_prompt: str, temperature: float = 0.7
    ) -> Dict[str, Any]:
        logger.info("MockProvider: processing request…")
        await asyncio.sleep(0.5)  # Simulate latency

        combined = (system_prompt + " " + user_prompt).lower()

        # ── 1b. Coding Submission Evaluator ──────────────────────────────────
        if "algorithm_correctness" in combined or "candidate source code:" in combined:
            import re as _re
            m = _re.search(r"test cases passed:\s*(\d+)/(\d+)", combined)
            passed_c, total_c = (int(m.group(1)), int(m.group(2))) if m else (0, 2)
            has_compile_err = "compilation error: none" not in combined and "compilation error:" in combined
            if has_compile_err:
                score_val = 12
                corr = "Compilation error prevented execution."
            elif total_c > 0:
                score_val = round(20 + (passed_c / total_c) * 70, 1)
                corr = f"Passed {passed_c}/{total_c} test cases."
            else:
                score_val = 45
                corr = "Static evaluation completed."
            parsed = {
                "score": score_val,
                "algorithm_correctness": corr,
                "time_complexity": "O(n)",
                "space_complexity": "O(n)",
                "code_quality": "Clean function signature and readable structure.",
                "strengths": ["Selected an appropriate data structure"] if passed_c > 0 else ["Attempted problem setup"],
                "mistakes_and_missing_edge_cases": [] if passed_c == total_c else ["Check edge cases such as empty inputs or duplicates."],
                "expected_approach": "Use a single-pass hash map or sliding window for optimal O(n) runtime.",
                "optimized_solution": "def solve(): pass",
                "recommended_practice_questions": ["Subarray Sum Equals K", "Group Anagrams"],
                "feedback": f"{corr} Review time complexity and boundary conditions.",
            }

        # ── 1. Resume Summarizer ─────────────────────────────────────────────
        # summarizer.py system: "You are a professional recruiting assistant…"
        # summarizer.py user:   contains "Resume Text:"
        elif "recruit" in combined or "resume text:" in combined:
            parsed = {
                "skills": ["Python", "FastAPI", "React", "SQL", "Docker", "Machine Learning"],
                "experience_years": 4,
                "top_projects": ["AI Interview Bot", "Sales Analytics Dashboard"],
                "summary": (
                    "A highly motivated software engineer with expertise in full-stack "
                    "development and AI integration. Passionate about building scalable systems."
                ),
                "seniority": "Mid-level"
            }

        # ── 2. Answer Evaluator ──────────────────────────────────────────────
        # evaluator.py system: "You are a senior technical interviewer…"
        # evaluator.py user:   contains "Candidate Answer:"
        elif "candidate answer:" in combined or "evaluate" in combined:
            # Estimate quality from answer length and keyword richness
            answer_section = user_prompt[user_prompt.lower().find("candidate answer:"):]
            answer_len = len(answer_section)
            import random, hashlib
            # Deterministic variation based on answer content hash
            seed = int(hashlib.md5(answer_section[:200].encode()).hexdigest(), 16) % 1000
            rng  = random.Random(seed)

            base_tech  = rng.uniform(5.5, 9.2)
            base_clar  = rng.uniform(5.8, 9.0)
            base_depth = rng.uniform(5.0, 8.8)
            base_comm  = rng.uniform(6.0, 9.3)

            # Boost scores for longer, detailed answers
            length_bonus = min(1.0, answer_len / 800)
            tech_s  = min(10.0, round(base_tech  + length_bonus * 0.8, 1))
            clar_s  = min(10.0, round(base_clar  + length_bonus * 0.5, 1))
            dep_s   = min(10.0, round(base_depth + length_bonus * 1.0, 1))
            comm_s  = min(10.0, round(base_comm  + length_bonus * 0.3, 1))

            feedback_opts = [
                "Solid answer with good structure. Consider adding more concrete examples from your past work.",
                "Good technical depth shown. Try to be more concise and lead with the key insight first.",
                "Clear communication style. Strengthening the architectural reasoning would elevate your response.",
                "Strong answer overall. Adding metrics or quantifiable outcomes would make it more compelling.",
                "Good breadth of knowledge demonstrated. Focus more on the 'why' behind your decisions.",
            ]
            parsed = {
                "technical_score":     tech_s,
                "clarity_score":       clar_s,
                "depth_score":         dep_s,
                "communication_score": comm_s,
                "feedback":            feedback_opts[seed % len(feedback_opts)],
                "is_follow_up_needed": bool(rng.random() > 0.6),
                "suggested_follow_up": None
            }

        # ── 3. Final Report Generator ────────────────────────────────────────
        # report_gen.py system: "…generate a comprehensive report…"
        # report_gen.py user:   contains "overall" or "final report"
        elif "report" in combined or "overall" in combined or "recommendation" in combined:
            parsed = {
                "overall_score": 82,
                "technical_score": 8.2,
                "problem_solving_score": 8.0,
                "communication_score": 8.4,
                "depth_score": 8.0,
                "summary": (
                    "A solid candidate who demonstrated good technical knowledge and "
                    "communication skills throughout the interview."
                ),
                "strengths": [
                    {"title": "Clear communication", "detail": "Explained decisions in a structured way."},
                    {"title": "Core concepts", "detail": "Demonstrated understanding of relevant fundamentals."},
                ],
                "weaknesses": [
                    {"title": "System design depth", "detail": "Add more detail when explaining trade-offs."},
                ],
                "improvement_plan": ["Practice explaining system design trade-offs."],
                "upskilling_plan": [
                    {"topic": "Distributed systems", "resource": "System Design Primer", "priority": "Medium"}
                ],
                "recommendation": "Hire",
            }

        # ── 4. Question Generator ────────────────────────────────────────────
        # question_gen.py system: "You are a professional technical interviewer…"
        # question_gen.py user:   the DYNAMIC_QUESTION_PROMPT (contains STAGE, CANDIDATE, etc.)
        elif "all questions already asked" in user_prompt.lower() and "current stage:" in user_prompt.lower():
            stage_questions = {
                "greeting": (
                    "Welcome! Could you introduce yourself, describe your technical focus, "
                    "and share what interests you about this role?"
                ),
                "background": (
                    "Could you walk me through your recent engineering experience and one "
                    "responsibility or milestone you are especially proud of?"
                ),
                "project_deep_dive": (
                    "Choose a significant project you worked on. What problem did it solve, "
                    "what architecture did you choose, and what trade-offs did you make?"
                ),
                "technical": (
                    "How would you design a reliable service for high request volume, including "
                    "its data consistency, caching, and failure-recovery strategy?"
                ),
                "problem_solving": (
                    "A production service suddenly has high latency under load. How would you "
                    "isolate the cause and reduce the impact while investigating?"
                ),
                "behavioral": (
                    "Tell me about a technical disagreement with a teammate. How did you assess "
                    "the options and reach a constructive outcome?"
                ),
                "candidate_questions": (
                    "What questions do you have about the role, the engineering team, or its "
                    "technical direction?"
                ),
            }
            stage = next(
                (key for key in stage_questions if f"({key})" in user_prompt.lower()),
                "greeting",
            )
            question = stage_questions[stage]

            parsed = {
                "question": question,
                "type": stage,
                "stage": stage,
                "is_interview_complete": False
            }

        # ── 5. Fallback ──────────────────────────────────────────────────────
        else:
            logger.warning(f"MockProvider: no pattern matched. system='{system_prompt[:80]}' user='{user_prompt[:80]}'")
            parsed = {
                "question": "Tell me about yourself and your technical background.",
                "type": "introduction",
                "stage": "greeting",
                "is_interview_complete": False
            }

        logger.info(f"MockProvider: returning keys={list(parsed.keys())}")
        return {"data": _ResponseWrapper(parsed), "error": None}


# ── GeminiProvider ─────────────────────────────────────────────────────────────

class GeminiProvider:
    """Gemini AI Provider with Circuit Breaker and auto-reset."""

    def __init__(self):
        self._failure_count = 0
        self._circuit_open = False
        self._circuit_open_until = None
        self._failure_threshold = 5
        self._reset_timeout = 30
        self._lock = asyncio.Lock()
        self._last_error = None
        self._is_config_error = False

    def _make_model(self):
        genai.configure(api_key=settings.GEMINI_API_KEY)
        return genai.GenerativeModel(model_name=settings.GEMINI_MODEL)

    async def _check_circuit(self) -> bool:
        async with self._lock:
            if self._is_config_error:
                return True
            if self._circuit_open:
                if datetime.now() > self._circuit_open_until:
                    logger.info("Circuit Breaker: Auto-reset — trying again (HALF-OPEN)")
                    self._circuit_open = False
                    self._failure_count = 0
                    return True
                remaining = int((self._circuit_open_until - datetime.now()).total_seconds())
                logger.warning(f"Circuit open. Retry in {remaining}s.")
                return False
            return True

    async def _record_failure(self, error_msg: str, is_config: bool = False):
        async with self._lock:
            self._last_error = error_msg
            self._is_config_error = is_config
            if is_config:
                logger.error(f"AI Config Error: {error_msg}")
                return
            self._failure_count += 1
            logger.error(f"AI Failure #{self._failure_count}: {error_msg}")
            if self._failure_count >= self._failure_threshold:
                self._circuit_open = True
                self._circuit_open_until = datetime.now() + timedelta(seconds=self._reset_timeout)
                logger.critical(f"CIRCUIT BREAKER OPENED — auto-resets at {self._circuit_open_until}")

    async def _record_success(self):
        async with self._lock:
            self._failure_count = 0
            self._circuit_open = False
            self._is_config_error = False
            self._last_error = None

    async def generate_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.7) -> Dict[str, Any]:
        if not settings.GEMINI_API_KEY or settings.GEMINI_API_KEY == "YOUR_GEMINI_API_KEY_HERE":
            msg = "Gemini API key not configured."
            return {"data": None, "error": msg}

        if not await self._check_circuit():
            remaining = int((self._circuit_open_until - datetime.now()).total_seconds()) if self._circuit_open_until else 30
            return {"data": None, "error": f"AI cooling down. Wait {remaining}s and retry."}

        full_prompt = f"{system_prompt}\n\n{user_prompt}"

        for attempt in range(2):
            try:
                model = self._make_model()
                response = await asyncio.wait_for(
                    asyncio.to_thread(
                        model.generate_content,
                        full_prompt,
                        generation_config=genai.types.GenerationConfig(
                            temperature=temperature,
                            response_mime_type="application/json",
                        ),
                    ),
                    timeout=25.0,
                )
                text = response.text.strip()
                if text.startswith("```"):
                    text = text.split("```")[1]
                    if text.startswith("json"):
                        text = text[4:]
                    text = text.strip()

                parsed = json.loads(text)
                await self._record_success()
                return {"data": _ResponseWrapper(parsed), "error": None}

            except Exception as e:
                err_str = str(e) or type(e).__name__
                is_config = any(kw in err_str.lower() for kw in [
                    "api key not valid", "invalid", "permission denied",
                    "api_key_invalid", "unauthenticated"
                ])
                logger.warning(f"Gemini attempt {attempt + 1} failed (config={is_config}): {err_str[:200]}")
                if is_config:
                    await self._record_failure(err_str, is_config=True)
                    return {"data": None, "error": "Gemini API key is invalid. Please update GEMINI_API_KEY in backend/.env"}
                if attempt < 1:
                    await asyncio.sleep(1.0)
                else:
                    await self._record_failure(err_str, is_config=False)
                    return {"data": None, "error": f"AI service error after 2 attempts: {err_str[:150]}"}

        return {"data": None, "error": "AI call failed unexpectedly."}


# ── OllamaProvider ─────────────────────────────────────────────────────────────

class OllamaProvider:
    """Ollama AI Provider for local inference."""

    def __init__(self):
        self.url = f"{settings.OLLAMA_URL}/api/generate"
        self.model = settings.OLLAMA_MODEL

    async def generate_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.7) -> Dict[str, Any]:
        payload = {
            "model": self.model,
            "prompt": f"System: {system_prompt}\n\nUser: {user_prompt}\n\nIMPORTANT: Return ONLY a valid JSON object.",
            "stream": False,
            "format": "json",
            "options": {"temperature": temperature}
        }
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(self.url, json=payload, timeout=httpx.Timeout(20.0, connect=5.0))
                response.raise_for_status()
                data = response.json()
                text = data.get("response", "").strip()
                if not text:
                    return {"data": None, "error": "Ollama returned an empty response."}
                parsed = json.loads(text)
                return {"data": _ResponseWrapper(parsed), "error": None}
        except httpx.ConnectError:
            return {"data": None, "error": "Local AI (Ollama) is not running. Run 'ollama run llama3'."}
        except httpx.TimeoutException:
            return {"data": None, "error": "Ollama timed out (20s)."}
        except json.JSONDecodeError as e:
            return {"data": None, "error": "Ollama returned invalid JSON."}
        except Exception as e:
            return {"data": None, "error": f"Local AI Error: {str(e)}"}


# ── Singletons ─────────────────────────────────────────────────────────────────
ai_provider = GeminiProvider()
ollama_provider = OllamaProvider()
mock_provider = MockProvider()


# ── Central dispatcher ─────────────────────────────────────────────────────────

async def openai_safe_call(client_method: Callable, **kwargs) -> Dict[str, Any]:
    """
    Central AI dispatcher. Routes to Gemini (ai_provider) if GEMINI_API_KEY is set,
    otherwise falls back to MockProvider.
    """
    messages = kwargs.get("messages", [])
    system_prompt = ""
    user_prompt = ""
    for msg in messages:
        role = msg.get("role", "")
        content = msg.get("content", "")
        if role == "system":
            system_prompt = content
        elif role == "user":
            user_prompt += content

    temperature = kwargs.get("temperature", 0.7)

    # Use Gemini if a valid key is provided
    if settings.GEMINI_API_KEY and not settings.GEMINI_API_KEY.startswith("your_") and settings.GEMINI_API_KEY != "YOUR_GEMINI_API_KEY_HERE":
        provider = ai_provider
    else:
        provider = mock_provider

    result = await provider.generate_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
    )

    if result.get("data"):
        try:
            content = result["data"].choices[0].message.content
            logger.debug(f"AI response: {content[:150]}…")
        except Exception:
            pass

    return result

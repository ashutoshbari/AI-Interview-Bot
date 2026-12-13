"""
Question Generator — dynamically produces the next interview question
based on candidate profile, interview stage, and conversation history.

ROOT CAUSE FIX: The previous stage formula `stages[len(history) // 2]` caused
GREETING to be selected again after the first answer (1//2=0). Replaced with
an explicit stage-progression system that tracks covered stages properly.
"""

import json
import logging
import re
import datetime
from openai import AsyncOpenAI
from app.config import settings
from app.utils.ai_utils import openai_safe_call

logger = logging.getLogger(__name__)

client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY or "placeholder")


# ── 9-Stage Interview Progression (Module 6) ─────────────────────────────────
STAGE_PROGRESSION = [
    # (stage_key, display_name, min_answered_to_enter, max_questions_in_stage)
    ("greeting",            "Introduction & Background",         0,  1),
    ("resume_based",        "Resume-Based Questions",            1,  2),
    ("project_deep_dive",   "Project Deep Dive",                 3,  2),
    ("core_technical",      "Core Technical Knowledge",          5,  2),
    ("problem_solving",     "Practical Problem Solving",         7,  1),
    ("coding",              "Coding & Programming",              8,  1),
    ("debugging",           "Real-World Scenarios & Debugging",  9,  1),
    ("behavioral",          "Behavioral & Communication",       10,  1),
    ("closing",             "Candidate Questions & Closing",    11,  1),
]


def _determine_stage(
    history: list,
    is_coding_role: bool = True,
    enable_coding: bool = True,
) -> tuple[str, str]:
    """
    Determine the current interview stage based on number of answered questions.
    Returns (stage_key, display_name).
    """
    answered_count = len([h for h in history if h.answer])

    current_stage = STAGE_PROGRESSION[0]
    for stage in STAGE_PROGRESSION:
        if answered_count >= stage[2]:  # min_answered_to_enter
            current_stage = stage
        else:
            break

    if current_stage[0] == "coding" and (not enable_coding or not is_coding_role):
        return "debugging", "Real-World Scenarios & Debugging"

    return current_stage[0], current_stage[1]


def _get_time_greeting() -> str:
    hour = datetime.datetime.now().hour
    if hour < 12:
        return "Good Morning"
    elif hour < 17:
        return "Good Afternoon"
    else:
        return "Good Evening"


def _tokenize(text: str) -> set:
    """Extract meaningful words from a question for similarity comparison."""
    words = re.findall(r'\b[a-z]{3,}\b', text.lower())
    stopwords = {
        "the", "and", "for", "you", "your", "can", "how", "what", "tell",
        "about", "did", "was", "were", "have", "that", "with", "this",
        "from", "when", "which", "where", "why", "would", "could", "should",
        "please", "describe", "explain", "walk", "through",
        "interview", "question", "answer", "role", "position", "ashvance", "tech"
    }
    return set(words) - stopwords


def _is_duplicate(new_question: str, history: list, threshold: float = 0.45) -> bool:
    """
    Check if a new question is semantically similar to any prior question.
    Uses Jaccard similarity on keyword tokens.
    """
    if not new_question or not history:
        return False

    new_tokens = _tokenize(new_question)
    if not new_tokens:
        return False

    # Check against ALL past questions to eliminate semantic repeats
    recent_questions = [h.question for h in history if h.question]

    for past_q in recent_questions:
        past_tokens = _tokenize(past_q)
        if not past_tokens:
            continue

        intersection = len(new_tokens & past_tokens)
        union = len(new_tokens | past_tokens)
        if union == 0:
            continue

        similarity = intersection / union
        if similarity >= threshold:
            logger.warning(
                f"[DupDetect] Rejected duplicate (similarity={similarity:.2f}): "
                f"'{new_question[:60]}' ≈ '{past_q[:60]}'"
            )
            return True

    return False


# ── Stage-specific fallback questions ───────────────────────────────────────
_FALLBACK_QUESTIONS = {
    "greeting": {
        "question": (
            f"{_get_time_greeting()}! Welcome to your ASHVANCE TECH interview. "
            "Could you briefly tell me about yourself and what kind of work you enjoy?"
        ),
        "type": "introduction",
        "stage": "greeting",
    },
    "background": {
        "question": (
            "Can you tell me about your recent work or study experience, "
            "and what your main day-to-day responsibilities were?"
        ),
        "type": "experience",
        "stage": "background",
    },
    "project_deep_dive": {
        "question": (
            "Pick one project from your resume that you are proud of. "
            "What did it do, and what was the hardest part you solved?"
        ),
        "type": "project",
        "stage": "project_deep_dive",
    },
    "technical": {
        "question": (
            "When you build a backend API or app that many people use at once, "
            "how do you keep it fast and prevent errors?"
        ),
        "type": "technical",
        "stage": "technical",
    },
    "problem_solving": {
        "question": (
            "Imagine a live feature suddenly becomes very slow for users. "
            "What steps would you take first to find and fix the problem?"
        ),
        "type": "problem_solving",
        "stage": "problem_solving",
    },
    "behavioral": {
        "question": (
            "Tell me about a time you disagreed with a teammate on how to build something. "
            "How did you work it out together?"
        ),
        "type": "behavioral",
        "stage": "behavioral",
    },
    "candidate_questions": {
        "question": (
            "We're almost done! Do you have any questions for me about the role "
            "or what it's like working at ASHVANCE TECH?"
        ),
        "type": "closing",
        "stage": "candidate_questions",
    },
    "resume_based": {
        "question": (
            "Looking at your resume, which technical skill or framework have you used most recently, "
            "and how did you apply it in a real project?"
        ),
        "type": "resume_based",
        "stage": "resume_based",
    },
    "core_technical": {
        "question": (
            "When you build a backend API or app that many people use at once, "
            "how do you keep it fast and prevent errors?"
        ),
        "type": "core_technical",
        "stage": "core_technical",
    },
    "coding": {
        "question": (
            "Let's walk through a practical coding problem: how would you design a function to "
            "find duplicate items efficiently in a large dataset, and what is its time complexity?"
        ),
        "type": "coding",
        "stage": "coding",
    },
    "debugging": {
        "question": (
            "Suppose a production service suddenly starts failing under load or poor input quality. "
            "How would you isolate the root cause step by step?"
        ),
        "type": "debugging",
        "stage": "debugging",
    },
    "closing": {
        "question": (
            "We're at the end of our interview! Do you have any questions for me about the role "
            "or engineering at ASHVANCE TECH?"
        ),
        "type": "closing",
        "stage": "closing",
    },
}


DYNAMIC_QUESTION_PROMPT = """You are Ananya Sharma, a Senior Technical Interviewer at ASHVANCE TECH conducting a live video interview.

CANDIDATE: {name}
POSITION: {position}
CURRENT STAGE: {stage_display} ({stage_key})
PROFILE SUMMARY:
{resume_summary}

RECENT INTERVIEW HISTORY (Last 6 exchanges):
{history}

ALL QUESTIONS ALREADY ASKED (STRICT RULE: NEVER repeat or rephrase any of these):
{asked_questions}

STAGE INSTRUCTIONS:
{stage_instructions}

CRITICAL RULES FOR ANANYA SHARMA:
1. Never use robotic acknowledgments. BANNED phrases: "Got it, thank you", "Thank you for sharing", "That's great", "Understood", "Certainly", "Awesome".
2. If RECENT INTERVIEW HISTORY has a previous answer, respond with one brief sentence that mirrors a concrete technical detail or trade-off they mentioned, then ask ONE crisp question.
3. Keep the ENTIRE spoken response under 40 words (1-2 sentences max). Ask about one topic at a time.
4. Use natural contractions ("you've", "let's", "that's", "didn't") and commas or em-dashes for spoken pacing. Plain spoken English only — zero markdown, bullet points, asterisks, emojis, or URLs.
5. Reference a specific skill or project from the candidate's resume or last answer naturally.
6. NEVER repeat or rephrase any question in "ALL QUESTIONS ALREADY ASKED".
7. If total answered questions >= {max_questions}, set is_interview_complete to true.

Return ONLY a valid JSON object:
{{
  "question": "...",
  "type": "{stage_key}",
  "stage": "{stage_key}",
  "is_interview_complete": false
}}
"""

STAGE_INSTRUCTIONS = {
    "greeting": (
        "Greet {name} warmly ({greeting}) and ask them to briefly introduce themselves "
        "and what interests them about {position}."
    ),
    "background": (
        "Ask a simple question about their recent work or learning journey and what they enjoyed most."
    ),
    "project_deep_dive": (
        "Pick one project from their resume and ask them in simple words what it does "
        "and one challenge they solved while building it."
    ),
    "technical": (
        "Ask one clear, practical technical question about a tool or language from their resume."
    ),
    "problem_solving": (
        "Give a short, realistic everyday scenario (like a slow page, a bug, or bad data) "
        "and ask how they would debug or fix it."
    ),
    "behavioral": (
        "Ask a friendly question about teamwork, handling feedback, or meeting a tight deadline."
    ),
    "candidate_questions": (
        "Ask if they have any questions about the role or the team at ASHVANCE TECH."
    ),
    "resume_based": (
        "Ask a specific, grounded question about a skill, framework, or role listed on their resume or matched with the job description."
    ),
    "core_technical": (
        "Ask one clear, practical technical question tailored to their experience level and the core technologies on their resume or JD."
    ),
    "coding": (
        "Introduce a practical coding exercise naturally, briefly explain the problem and expected output, "
        "and invite the candidate to select their preferred language in the coding editor."
    ),
    "debugging": (
        "Present a realistic production debugging or performance degradation scenario tied to their stack and ask how they would investigate and fix it."
    ),
    "closing": (
        "Thank them briefly and ask if they have any questions about the role or engineering at ASHVANCE TECH."
    ),
}


async def generate_next_question(candidate, history: list) -> dict:
    """
    Generate the next interview question dynamically.

    KEY FIX: Stage is now determined by explicit progression logic, not the
    broken `len(history) // 2` formula that caused greeting to repeat.

    Falls back to a curated stage-appropriate question on any AI failure.
    Max 3 attempts to avoid duplicate questions.
    """
    answered_count = len([h for h in history if h.answer])
    max_questions = getattr(settings, "QUESTIONS_PER_INTERVIEW", 12)

    # Check if interview should end
    if answered_count >= max_questions:
        logger.info(f"[QuestionGen] Interview complete: {answered_count}/{max_questions} questions answered")
        return {"question": None, "type": "closing", "stage": "closing", "is_interview_complete": True}

    # Determine correct stage (THE ROOT CAUSE FIX)
    stage_key, stage_display = _determine_stage(history)
    logger.info(f"[QuestionGen] answered={answered_count} → stage={stage_key}")

    # Check closing stage
    if stage_key == "closing" and answered_count >= 11:
        return {
            **_FALLBACK_QUESTIONS["closing"],
            "is_interview_complete": False,
        }

    # Build profile info
    profile_info = _build_profile_info(candidate)

    # Format recent history (last 6 exchanges)
    answered = [h for h in history if h.answer]
    history_text = _format_history(answered[-6:])

    # Build list of already-asked questions for duplicate prevention
    asked_questions_text = "\n".join(
        f"- {h.question}" for h in history[-10:] if h.question
    ) or "None yet."

    # Stage-specific instructions
    stage_instr = STAGE_INSTRUCTIONS.get(stage_key, STAGE_INSTRUCTIONS["technical"])
    if stage_key == "greeting":
        stage_instr = stage_instr.format(
            greeting=_get_time_greeting(),
            name=candidate.name,
            position=candidate.position or "Software Engineer",
        )

    prompt = DYNAMIC_QUESTION_PROMPT.format(
        name=candidate.name,
        position=candidate.position or "Software Engineer",
        stage_display=stage_display,
        stage_key=stage_key,
        resume_summary=profile_info,
        history=history_text,
        asked_questions=asked_questions_text,
        stage_instructions=stage_instr,
        max_questions=max_questions,
    )

    token_est = len(prompt) // 4
    logger.info(f"[QuestionGen] Stage={stage_key} History={answered_count} Prompt~{token_est}tok")

    if token_est > 4500:
        logger.warning(f"[QuestionGen] Prompt too long ({token_est} tok) — using fallback")
        fb = _FALLBACK_QUESTIONS.get(stage_key, _FALLBACK_QUESTIONS["technical"])
        return {**fb, "is_interview_complete": False}

    # Attempt generation with duplicate prevention (max 3 tries)
    for attempt in range(3):
        result = await openai_safe_call(
            client.chat.completions.create,
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": "You are a senior technical interviewer. Return JSON only."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.75 + (attempt * 0.05),  # Slightly increase temp on retry
            max_tokens=500,
            response_format={"type": "json_object"},
        )

        if result["error"]:
            logger.warning(f"[QuestionGen] AI error (attempt {attempt+1}): {result['error']}")
            break  # Use fallback

        try:
            content = result["data"].choices[0].message.content.strip()
            data = json.loads(content)
            question_text = data.get("question", "").strip()

            if not question_text:
                logger.warning(f"[QuestionGen] Empty question on attempt {attempt+1}")
                continue

            # Duplicate check
            if _is_duplicate(question_text, history):
                logger.info(f"[QuestionGen] Duplicate detected, retrying (attempt {attempt+1})")
                continue

            # Force correct stage key in response
            data["stage"] = stage_key
            data["is_interview_complete"] = data.get("is_interview_complete", False)

            logger.info(f"[QuestionGen] ✅ Generated: stage={stage_key} complete={data.get('is_interview_complete')}")
            return data

        except Exception as e:
            logger.error(f"[QuestionGen] Parse error (attempt {attempt+1}): {e}")
            continue

    # All attempts failed — use fallback
    logger.warning(f"[QuestionGen] Using fallback for stage={stage_key}")
    fb = _FALLBACK_QUESTIONS.get(stage_key, _FALLBACK_QUESTIONS["technical"])
    return {**fb, "is_interview_complete": False}


def _build_profile_info(candidate) -> str:
    """Build a rich grounded profile string from structured resume, position, and optional JD."""
    parts = []
    pos = getattr(candidate, "position", None) or "Software Engineer"
    exp_lvl = getattr(candidate, "experience_level", None)
    exp_yrs = getattr(candidate, "experience_years", None)
    if exp_lvl or exp_yrs is not None:
        parts.append(f"Declared Experience: {exp_lvl or 'N/A'} ({exp_yrs if exp_yrs is not None else 'N/A'} years)")

    try:
        if candidate.resume_summary:
            try:
                s = json.loads(candidate.resume_summary)
                skills = s.get("skills") or []
                if not skills and isinstance(s.get("technical_skills"), dict):
                    for vals in s["technical_skills"].values():
                        if isinstance(vals, list):
                            skills.extend(vals)
                projects = s.get("projects") or []
                proj_lines = []
                for p in projects[:4]:
                    if isinstance(p, dict) and p.get("name"):
                        techs = ", ".join(p.get("technologies") or [])
                        proj_lines.append(f"- {p['name']} ({techs}): {p.get('problem_solved') or p.get('candidate_contribution') or ''}")
                if not proj_lines and s.get("top_projects"):
                    proj_lines = [f"- {tp}" for tp in s["top_projects"][:4]]
                parts.append(
                    f"Skills: {', '.join(skills[:20])}\n"
                    f"Experience: {s.get('total_experience_years', s.get('experience_years', 'N/A'))} years | Seniority: {s.get('seniority', 'N/A')}\n"
                    f"Summary: {s.get('professional_summary') or s.get('summary', '')}\n"
                    f"Projects:\n" + ("\n".join(proj_lines) if proj_lines else "None listed")
                )
            except (json.JSONDecodeError, TypeError):
                parts.append(str(candidate.resume_summary)[:1000])
    except AttributeError:
        pass

    if not parts and getattr(candidate, "resume_text", None):
        parts.append(candidate.resume_text[:1800])

    jd_text = getattr(candidate, "job_description_text", None)
    if jd_text:
        parts.append(f"Target Job Description (match={getattr(candidate, 'jd_match_score', 'N/A')}%):\n{jd_text[:1000]}")

    if not parts:
        parts.append(f"Candidate applying for {pos} position.")

    return "\n\n".join(parts)


def _format_history(answered: list) -> str:
    """Format answered Q&A pairs for the prompt."""
    if not answered:
        return "No previous answers yet. This is the start of the interview."

    parts = []
    for h in answered:
        answer_preview = (h.answer or "[No answer]")[:400]
        parts.append(f"Q: {h.question}\nA: {answer_preview}")
    return "\n\n".join(parts)

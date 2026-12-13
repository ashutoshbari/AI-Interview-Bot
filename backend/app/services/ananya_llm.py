"""
Ananya Sharma Conversational LLM Service

Streams real-time, natural Indian-English technical interview turns (<40 words)
for WebRTC avatar speech synthesis via OpenAI-compatible SSE chunks.
Never delegates spoken dialogue to MockProvider.
"""

import asyncio
import json
import logging
import re
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple

import google.generativeai as genai
from openai import AsyncOpenAI

from app.config import settings
from app.services.question_gen import (
    STAGE_INSTRUCTIONS,
    _build_profile_info,
    _determine_stage,
    _format_history,
    _get_time_greeting,
)

logger = logging.getLogger(__name__)

BANNED_FILLERS = (
    "got it, thank you",
    "got it thank you",
    "thank you for sharing",
    "thanks for sharing",
    "that's great",
    "thats great",
    "understood",
    "certainly",
    "awesome",
)

_BANNED_PREFIX_RE = re.compile(
    r"^\s*(?:"
    + "|".join(re.escape(p) for p in BANNED_FILLERS)
    + r")[\s,!.\-—:]*",
    re.IGNORECASE,
)

_CLARIFICATION_PATTERNS = (
    r"\brepeat\b",
    r"\bclarify\b",
    r"\brephrase\b",
    r"\bcome again\b",
    r"\bdidn'?t (?:catch|hear|get)\b",
    r"\bpardon\b",
    r"\bsay that again\b",
    r"\bwhat do you mean\b",
    r"\bcan you explain what you meant\b",
    r"\bsorry[,\s]+(?:what|which|could you)\b",
)
_CLARIFICATION_RE = re.compile("|".join(_CLARIFICATION_PATTERNS), re.IGNORECASE)

_EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001FAFF"
    "\U00002700-\U000027BF"
    "\U00002600-\U000026FF"
    "]+",
    flags=re.UNICODE,
)


def has_real_llm_key() -> bool:
    """Return True only if a non-placeholder Gemini or OpenAI key is configured."""
    openai_ok = bool(
        settings.OPENAI_API_KEY
        and not settings.OPENAI_API_KEY.startswith("your_")
        and settings.OPENAI_API_KEY not in ("placeholder", "YOUR_OPENAI_API_KEY_HERE")
    )
    gemini_ok = bool(
        settings.GEMINI_API_KEY
        and not settings.GEMINI_API_KEY.startswith("your_")
        and settings.GEMINI_API_KEY != "YOUR_GEMINI_API_KEY_HERE"
    )
    return openai_ok or gemini_ok


def is_clarification_request(answer_text: str) -> bool:
    """Detect whether the candidate is asking for clarification rather than answering."""
    cleaned = (answer_text or "").strip()
    if not cleaned:
        return False
    word_count = len(cleaned.split())
    if word_count <= 20 and _CLARIFICATION_RE.search(cleaned):
        return True
    return False


def sanitize_spoken_turn(text: str, max_words: int = 40) -> str:
    """
    Clean raw LLM output into natural spoken text under `max_words`:
    - Strip markdown, bullets, asterisks, emojis
    - Strip banned robotic opening fillers
    - Trim cleanly to a sentence boundary when exceeding max_words
    """
    if not text:
        return ""

    cleaned = text.replace("\r\n", " ").replace("\n", " ")
    # Remove markdown & LaTeX formatting tokens
    cleaned = re.sub(r"[*_`#>$]+", "", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", cleaned)
    cleaned = _EMOJI_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    # Repeatedly strip banned robotic openers in case two are chained
    for _ in range(3):
        updated = _BANNED_PREFIX_RE.sub("", cleaned).strip()
        if updated == cleaned:
            break
        cleaned = updated

    # Remove standalone mid-sentence banned filler sentences if emitted
    for filler in BANNED_FILLERS:
        cleaned = re.sub(
            rf"(?:^|(?<=[.!?]\s)){re.escape(filler)}[\s,!.\-—]*",
            "",
            cleaned,
            flags=re.IGNORECASE,
        ).strip()

    if not cleaned:
        return ""

    # Capitalize opening letter after stripping prefixes
    if cleaned[0].islower():
        cleaned = cleaned[0].upper() + cleaned[1:]

    words = cleaned.split()
    if len(words) > max_words:
        trimmed = " ".join(words[:max_words])
        # Prefer ending at the last clean sentence/question boundary
        last_punct = max(trimmed.rfind("?"), trimmed.rfind("."))
        if last_punct >= len(trimmed) // 2:
            cleaned = trimmed[: last_punct + 1].strip()
        else:
            cleaned = trimmed.rstrip(",;:-—") + "?"

    return cleaned


def build_ananya_system_prompt(
    candidate,
    history: list,
    stage_key: str,
    stage_display: str,
    clarification_mode: bool = False,
    current_question: Optional[str] = None,
    is_closing: bool = False,
    coding_problem: Optional[Dict[str, Any]] = None,
    coding_submission: Optional[Dict[str, Any]] = None,
    coding_in_progress: bool = False,
) -> str:
    """Build Ananya Sharma's persona and behavioral instructions."""
    profile_info = _build_profile_info(candidate)
    answered = [h for h in history if getattr(h, "answer", None)]
    history_text = _format_history(answered[-5:])
    asked = "\n".join(f"- {h.question}" for h in history[-8:] if getattr(h, "question", None)) or "None yet."

    stage_instr = STAGE_INSTRUCTIONS.get(stage_key, STAGE_INSTRUCTIONS["technical"])
    if stage_key == "greeting":
        stage_instr = stage_instr.format(
            greeting=_get_time_greeting(),
            name=candidate.name,
            position=candidate.position or "Software Engineer",
        )

    if coding_in_progress and coding_problem:
        mode_guidance = (
            f"The candidate is currently working in the live coding editor on \"{coding_problem.get('title')}\".\n"
            f"Problem summary: {coding_problem.get('statement', '')[:300]}\n"
            "Briefly answer their question or give a subtle hint without writing the solution for them, "
            "and remind them they can run tests or click Done & Submit when ready."
        )
    elif clarification_mode and current_question:
        mode_guidance = (
            f'The candidate asked for clarification on your last question: "{current_question}".\n'
            "Briefly rephrase or clarify that exact question in simpler everyday words so they can answer it now. "
            "Do NOT evaluate or move to a new topic yet."
        )
    elif is_closing:
        mode_guidance = (
            "The interview questions are complete. Thank the candidate warmly using their first name, "
            "mention the ASHVANCE TECH team will review their evaluation, and wish them well — under 35 words."
        )
    elif coding_submission:
        sub_lang = coding_submission.get("language", "python")
        sub_title = coding_submission.get("problem_title", "the coding problem")
        passed_c = coding_submission.get("passed_cases", 0)
        total_c = coding_submission.get("total_cases", 0)
        comp_err = coding_submission.get("compile_error") or ""
        rt_err = coding_submission.get("stderr") or ""
        err_note = comp_err[:200] or rt_err[:200] or "None"
        src_preview = (coding_submission.get("source_code") or "")[:1200]
        mode_guidance = (
            f"The candidate just completed the live coding round for \"{sub_title}\" in {sub_lang}.\n"
            f"Test cases passed: {passed_c}/{total_c}. Errors: {err_note}.\n"
            f"Reported complexity: Time {coding_submission.get('time_complexity') or 'N/A'}, Space {coding_submission.get('space_complexity') or 'N/A'}.\n"
            f"Submitted Code:\n{src_preview}\n\n"
            "Acknowledge their submission briefly by referencing one concrete detail from their ACTUAL code "
            "(such as the data structure/loop they used, test result, or error), then ask ONE targeted follow-up question "
            "about their actual solution (e.g., why they chose this approach, time/space complexity, edge cases, or scaling to larger inputs)."
        )
    elif stage_key == "coding" and coding_problem:
        mode_guidance = (
            "We are entering the live coding round. Naturally introduce the practical coding exercise, "
            f"explain the problem \"{coding_problem.get('title')}\" ({coding_problem.get('statement', '')[:260]}) "
            f"and expected output ({coding_problem.get('sample_output', '')}), and invite them to choose their preferred language "
            "in the split-screen coding editor and click Done & Submit when finished."
        )
    else:
        mode_guidance = (
            f"Current stage: {stage_display} ({stage_key}).\n"
            f"Stage objective: {stage_instr}"
        )

    word_limit_rule = (
        "5. Keep the ENTIRE response under 58 words (2 short sentences) so the coding task and expected output are clear."
        if (stage_key == "coding" and coding_problem and not coding_in_progress)
        else "5. Keep the ENTIRE response under 45 words (1-2 sentences). Ask one thing at a time."
    )

    return f"""You are Ananya Sharma, a Senior Technical Interviewer at ASHVANCE TECH conducting a live WebRTC video interview.

CANDIDATE PROFILE:
Name: {candidate.name}
Role: {candidate.position or "Software Engineer"}
{profile_info}

RECENT CONVERSATION:
{history_text}

ALREADY ASKED (NEVER REPEAT):
{asked}

CURRENT TURN OBJECTIVE:
{mode_guidance}

NON-NEGOTIABLE CONVERSATIONAL & SPOKEN STYLE RULES:
1. INTENT FIRST: If the candidate asks a question (e.g., about the role, timeline, sponsorship, or a hint) or reports an audio/tech issue, address that directly first in one helpful sentence before gently guiding back to the current question. Never ignore their question or jump randomly to an unrelated resume topic.
2. FOLLOW-UPS: If their previous answer is incomplete or mentions a specific tool/decision, ask a targeted follow-up on that exact point rather than switching subjects abruptly.
3. BANNED PHRASES — never say "Got it, thank you", "Thank you for sharing", "That's great", "Understood", "Certainly", or "Awesome".
4. Acknowledge their previous technical point by briefly mirroring one concrete detail or trade-off they mentioned in one natural clause, then ask ONE crisp question.
{word_limit_rule}
6. Use natural contractions ("you've", "let's", "that's", "didn't") and commas or em-dashes for natural voice pacing.
7. Output ONLY plain spoken words — zero markdown, asterisks, bullet points, JSON, prefixes like "Ananya:", or emojis."""


async def stream_ananya_tokens(
    system_prompt: str,
    user_message: str,
    temperature: float = 0.65,
    max_tokens: int = 120,
) -> AsyncGenerator[str, None]:
    """
    Yield raw token chunks from OpenAI (if configured) or Gemini.
    Raises RuntimeError if no real LLM key is configured or provider fails.
    """
    openai_ok = bool(
        settings.OPENAI_API_KEY
        and not settings.OPENAI_API_KEY.startswith("your_")
        and settings.OPENAI_API_KEY not in ("placeholder", "YOUR_OPENAI_API_KEY_HERE")
    )
    gemini_ok = bool(
        settings.GEMINI_API_KEY
        and not settings.GEMINI_API_KEY.startswith("your_")
        and settings.GEMINI_API_KEY != "YOUR_GEMINI_API_KEY_HERE"
    )

    if not openai_ok and not gemini_ok:
        raise RuntimeError(
            "No live LLM API key configured (set GEMINI_API_KEY or OPENAI_API_KEY on the backend)."
        )

    if openai_ok:
        client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
        stream = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            temperature=temperature,
            max_tokens=max_tokens,
            stream=True,
        )
        async for chunk in stream:
            delta = chunk.choices[0].delta.content if chunk.choices else None
            if delta:
                yield delta
        return

    # Stream from Gemini using a background thread + asyncio.Queue so the event loop stays responsive
    genai.configure(api_key=settings.GEMINI_API_KEY)
    model = genai.GenerativeModel(model_name=settings.GEMINI_MODEL)
    prompt = f"{system_prompt}\n\nCANDIDATE JUST SAID:\n{user_message}\n\nAnanya Sharma:"
    # Ensure Gemini 2.5 thinking models have plenty of token budget beyond internal thoughts
    effective_max_tokens = max(max_tokens, 512)

    queue: asyncio.Queue[Tuple[str, Optional[object]]] = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def _extract_chunk_text(chunk) -> str:
        """Safely extract text from Gemini stream chunks without raising ValueError on empty parts."""
        candidates = getattr(chunk, "candidates", None) or []
        if candidates:
            content = getattr(candidates[0], "content", None)
            parts = getattr(content, "parts", None) or []
            texts: List[str] = []
            for part in parts:
                # Skip internal reasoning/thought parts if surfaced by newer Gemini models
                if getattr(part, "thought", False):
                    continue
                t = getattr(part, "text", None)
                if t:
                    texts.append(t)
            return "".join(texts)
        try:
            return chunk.text or ""
        except Exception:  # noqa: BLE001
            return ""

    def _run_gemini_stream():
        try:
            response = model.generate_content(
                prompt,
                generation_config=genai.types.GenerationConfig(
                    temperature=temperature,
                    max_output_tokens=effective_max_tokens,
                ),
                stream=True,
            )
            for chunk in response:
                part_text = _extract_chunk_text(chunk)
                if part_text:
                    loop.call_soon_threadsafe(queue.put_nowait, ("chunk", part_text))
            loop.call_soon_threadsafe(queue.put_nowait, ("done", None))
        except Exception as exc:  # noqa: BLE001
            loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))

    worker = asyncio.create_task(asyncio.to_thread(_run_gemini_stream))
    try:
        while True:
            kind, payload = await queue.get()
            if kind == "chunk":
                yield str(payload)
            elif kind == "done":
                break
            elif kind == "error":
                raise RuntimeError(f"Gemini streaming failed: {payload}") from payload  # type: ignore[arg-type]
    finally:
        if not worker.done():
            worker.cancel()


def compute_stage_for_turn(
    history: list,
    is_coding_role: bool = True,
    enable_coding: bool = True,
) -> Tuple[str, str]:
    """Expose stage helper from question_gen for Ananya conversational turns."""
    return _determine_stage(history, is_coding_role=is_coding_role, enable_coding=enable_coding)


def split_ready_sentences(buffer: str) -> Tuple[List[str], str]:
    """
    Split complete spoken sentences/clauses from a growing buffer for immediate
    WebRTC voice synthesis while preserving incomplete trailing text.
    """
    sentences: List[str] = []
    remaining = buffer
    while True:
        match = re.search(r"([.?!])\s+", remaining)
        if not match:
            break
        end_idx = match.end()
        sentence = remaining[: match.start() + 1].strip()
        if sentence:
            sentences.append(sentence)
        remaining = remaining[end_idx:]
    return sentences, remaining

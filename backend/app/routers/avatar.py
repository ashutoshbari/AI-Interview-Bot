"""
LiveAvatar WebRTC, Deepgram STT & Ananya Sharma OpenAI-Compatible SSE Router
"""

import asyncio
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
import app.database as _database
from app.database import get_db
from app.models.candidate import Candidate
from app.models.interview import Interview
from app.models.platform import CodingSubmission
from app.services.ananya_llm import (
    build_ananya_system_prompt,
    compute_stage_for_turn,
    has_real_llm_key,
    is_clarification_request,
    sanitize_spoken_turn,
    stream_ananya_tokens,
)
from app.services.coding_integration import (
    get_active_coding_state,
    is_coding_enabled_for_candidate,
    serialize_coding_submission,
    start_or_resume_coding_round,
)
from app.services.coding_questions import select_problem_for_candidate
from app.services.evaluator import evaluate_answer

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["live-avatar"])

_PLACEHOLDER_PREFIXES = ("your_", "YOUR_", "placeholder")


def _is_configured(value: str) -> bool:
    val = (value or "").strip()
    if not val:
        return False
    return not any(val.startswith(p) for p in _PLACEHOLDER_PREFIXES)


async def _resolve_candidate(
    db: AsyncSession,
    candidate_id: Optional[int] = None,
    secure_token: Optional[str] = None,
) -> Candidate:
    if candidate_id is not None:
        result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
        cand = result.scalar_one_or_none()
    elif secure_token:
        result = await db.execute(
            select(Candidate).where(Candidate.secure_token == secure_token)
        )
        cand = result.scalar_one_or_none()
    else:
        raise HTTPException(
            status_code=400,
            detail="Either candidate_id or secure_token is required.",
        )

    if not cand:
        raise HTTPException(status_code=404, detail="Candidate not found.")
    return cand


# ── Schemas ──────────────────────────────────────────────────────────────────


class AvatarSessionRequest(BaseModel):
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None
    mode: Optional[str] = Field(default=None, pattern="^(FULL|LITE)$")
    face_id: Optional[str] = Field(
        default=None,
        pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$",
    )


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatCompletionsRequest(BaseModel):
    model: Optional[str] = "ananya-sharma-interviewer"
    messages: List[ChatMessage] = Field(default_factory=list)
    stream: bool = True
    temperature: float = 0.65
    max_tokens: int = 120
    candidate_id: Optional[int] = None
    secure_token: Optional[str] = None
    question_order: Optional[int] = None
    answer_text: Optional[str] = None
    clarification_only: bool = False
    coding_completed: bool = False
    coding_submission_id: Optional[int] = None


def _build_capabilities() -> Dict[str, Any]:
    liveavatar_ok = _is_configured(settings.LIVEAVATAR_API_KEY) and _is_configured(
        settings.LIVEAVATAR_AVATAR_ID
    )
    simli_ok = _is_configured(settings.SIMLI_API_KEY)
    deepgram_ok = _is_configured(settings.DEEPGRAM_API_KEY)
    llm_ok = has_real_llm_key()
    recommended = (
        "liveavatar"
        if liveavatar_ok
        else "simli"
        if simli_ok
        else "studio"
    )
    return {
        "liveavatar_configured": liveavatar_ok,
        "simli_configured": simli_ok,
        "deepgram_configured": deepgram_ok,
        "llm_configured": llm_ok,
        "tts_configured": True,
        "stt_fallback_configured": llm_ok,
        "recommended_mode": recommended,
    }


async def _load_candidate_bootstrap(db: AsyncSession, candidate: Candidate) -> Dict[str, Any]:
    q_result = await db.execute(
        select(Interview)
        .where(Interview.candidate_id == candidate.id)
        .order_by(Interview.question_order)
    )
    history = list(q_result.scalars().all())
    unanswered = next((h for h in history if not h.answer), None)
    answered_count = len([h for h in history if h.answer])
    coding_enabled = is_coding_enabled_for_candidate(candidate)
    active_coding = await get_active_coding_state(db, candidate) if coding_enabled else None
    return {
        "candidate_id": candidate.id,
        "candidate_name": candidate.name,
        "position": candidate.position or "Software Engineer",
        "current_stage": candidate.current_stage or "greeting",
        "answered_count": answered_count,
        "max_questions": getattr(settings, "QUESTIONS_PER_INTERVIEW", 12),
        "opening_question": unanswered.question if unanswered else None,
        "question_order": unanswered.question_order if unanswered else None,
        "is_completed": candidate.status == "COMPLETED",
        "enable_coding_interview": coding_enabled,
        "coding_round": active_coding,
    }


# ── 0. GET /api/avatar/capabilities & POST /api/avatar/bootstrap ─────────────


@router.get("/avatar/capabilities")
async def get_avatar_capabilities():
    """Report which real-time media and LLM providers are configured on the backend."""
    return _build_capabilities()


@router.post("/avatar/bootstrap")
async def bootstrap_studio_session(
    payload: AvatarSessionRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Initialize an interactive Studio Mode interview session using the backend's
    configured LLM + Edge Neural TTS + browser/Gemini STT without requiring HeyGen/Deepgram keys.
    """
    if not has_real_llm_key():
        raise HTTPException(
            status_code=503,
            detail={
                "message": "No LLM API key configured on the backend (set GEMINI_API_KEY or OPENAI_API_KEY).",
                "configured": False,
                "missing_keys": ["GEMINI_API_KEY"],
            },
        )

    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )
    info = await _load_candidate_bootstrap(db, candidate)
    return {
        "mode": "STUDIO",
        "capabilities": _build_capabilities(),
        **info,
    }


@router.post("/avatar/simli-session")
async def create_simli_session(
    payload: AvatarSessionRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Create a Simli WebRTC session token server-side so SIMLI_API_KEY stays off the client.
    Simli offers 50 free neural video minutes/month without a credit card.
    """
    if not _is_configured(settings.SIMLI_API_KEY):
        raise HTTPException(
            status_code=503,
            detail={
                "message": "Simli neural video provider is not configured on the backend. Set SIMLI_API_KEY.",
                "configured": False,
                "missing_keys": ["SIMLI_API_KEY"],
            },
        )

    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )

    face_id = (
        payload.face_id.strip()
        if payload.face_id
        else (
            settings.SIMLI_FACE_ID.strip()
            if _is_configured(settings.SIMLI_FACE_ID)
            else "a6d08e06-038a-4b32-84ae-b02e0f0f1140"
        )
    )
    api_base = settings.SIMLI_API_URL.rstrip("/")
    token_url = f"{api_base}/compose/token"

    simli_payload: Dict[str, Any] = {
        "faceId": face_id,
        "handleSilence": True,
        "maxSessionLength": 900,
        "maxIdleTime": 300,
        "streaming_width": 1280,
        "streaming_height": 720,
    }
    if _is_configured(settings.SIMLI_BACKGROUND_ID):
        simli_payload["background_id"] = settings.SIMLI_BACKGROUND_ID.strip()
    if face_id == "a6d08e06-038a-4b32-84ae-b02e0f0f1140":
        simli_payload.update({
            "avatar_position_x": 0.5,
            "avatar_position_y": 1.0,
            "camera": {
                "pos_x_off": 0.24,
                "pos_y_off": -0.34,
                "pos_z_off": 0.22,
                "zoom": 0.82,
            },
        })

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(18.0, connect=6.0)) as client:
            resp = await client.post(
                token_url,
                headers={
                    "Content-Type": "application/json",
                    "x-simli-api-key": settings.SIMLI_API_KEY.strip(),
                },
                json=simli_payload,
            )
    except httpx.TimeoutException as exc:
        logger.error("Simli session token timed out: %s", exc)
        raise HTTPException(
            status_code=504,
            detail={"message": "Timed out connecting to Simli video service.", "configured": True},
        ) from exc
    except httpx.RequestError as exc:
        logger.error("Simli session token request failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail={"message": "Unable to reach Simli video service.", "configured": True},
        ) from exc

    if resp.status_code >= 400:
        err_preview = resp.text[:300]
        logger.error("Simli API error %s: %s", resp.status_code, err_preview)
        raise HTTPException(
            status_code=502,
            detail={
                "message": f"Simli rejected session creation (HTTP {resp.status_code}).",
                "provider_error": err_preview,
                "configured": True,
            },
        )

    raw = resp.json()
    session_token = raw.get("session_token") if isinstance(raw, dict) else None
    if isinstance(raw, dict) and raw.get("warnings"):
        logger.warning("Simli session warnings for face %s: %s", face_id, raw.get("warnings"))
    if not session_token:
        raise HTTPException(
            status_code=502,
            detail={"message": "Simli returned no session_token.", "configured": True},
        )

    info = await _load_candidate_bootstrap(db, candidate)
    return {
        "mode": "SIMLI",
        "session_token": session_token,
        "face_id": face_id,
        **info,
    }


# ── 1. POST /api/avatar/session ──────────────────────────────────────────────


@router.post("/avatar/session")
async def create_avatar_session(
    payload: AvatarSessionRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Create a HeyGen LiveAvatar WebRTC session token server-side so LIVEAVATAR_API_KEY
    never reaches the browser. Fails cleanly with HTTP 503 when unconfigured without
    modifying candidate or interview records.
    """
    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )

    missing_keys: List[str] = []
    if not _is_configured(settings.LIVEAVATAR_API_KEY):
        missing_keys.append("LIVEAVATAR_API_KEY")
    if not _is_configured(settings.LIVEAVATAR_AVATAR_ID):
        missing_keys.append("LIVEAVATAR_AVATAR_ID")

    if missing_keys:
        raise HTTPException(
            status_code=503,
            detail={
                "message": (
                    "LiveAvatar video provider is not configured on the backend. "
                    f"Missing environment variable(s): {', '.join(missing_keys)}."
                ),
                "configured": False,
                "missing_keys": missing_keys,
            },
        )

    mode = (payload.mode or settings.LIVEAVATAR_MODE or "FULL").upper()
    if mode not in ("FULL", "LITE"):
        mode = "FULL"

    token_body: Dict[str, Any] = {
        "mode": mode,
        "avatar_id": settings.LIVEAVATAR_AVATAR_ID,
    }
    if mode == "FULL":
        persona: Dict[str, Any] = {"language": "en"}
        if _is_configured(settings.LIVEAVATAR_VOICE_ID):
            persona["voice_id"] = settings.LIVEAVATAR_VOICE_ID
        if _is_configured(settings.LIVEAVATAR_CONTEXT_ID):
            persona["context_id"] = settings.LIVEAVATAR_CONTEXT_ID
        if len(persona) > 1:
            token_body["avatar_persona"] = persona

    api_base = settings.LIVEAVATAR_API_URL.rstrip("/")
    token_url = f"{api_base}/v1/sessions/token"

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
            resp = await client.post(
                token_url,
                headers={
                    "X-API-KEY": settings.LIVEAVATAR_API_KEY,
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                json=token_body,
            )
    except httpx.TimeoutException as exc:
        logger.error("LiveAvatar session token timed out: %s", exc)
        raise HTTPException(
            status_code=504,
            detail={
                "message": "Timed out connecting to LiveAvatar session service.",
                "configured": True,
            },
        ) from exc
    except httpx.RequestError as exc:
        logger.error("LiveAvatar session token request failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail={
                "message": "Unable to reach LiveAvatar session service.",
                "configured": True,
            },
        ) from exc

    if resp.status_code >= 400:
        err_preview = resp.text[:300]
        logger.error("LiveAvatar API error %s: %s", resp.status_code, err_preview)
        raise HTTPException(
            status_code=502,
            detail={
                "message": f"LiveAvatar rejected session creation (HTTP {resp.status_code}).",
                "provider_error": err_preview,
                "configured": True,
            },
        )

    raw = resp.json()
    data = raw.get("data", raw) if isinstance(raw, dict) else {}
    session_id = data.get("session_id")
    session_token = data.get("session_token")
    if not session_token:
        raise HTTPException(
            status_code=502,
            detail={
                "message": "LiveAvatar returned no session_token.",
                "configured": True,
            },
        )

    info = await _load_candidate_bootstrap(db, candidate)
    return {
        "session_id": session_id,
        "session_token": session_token,
        "mode": mode,
        "liveavatar_api_url": api_base,
        **info,
    }


# ── 2. POST /api/avatar/end ──────────────────────────────────────────────────


@router.post("/avatar/end")
async def end_avatar_session(request: Request):
    """
    Gracefully terminate a LiveAvatar session. Accepts both application/json
    and text/plain payloads from navigator.sendBeacon on page unload.
    """
    session_id: Optional[str] = None
    session_token: Optional[str] = None

    try:
        raw_bytes = await request.body()
        if raw_bytes:
            parsed = json.loads(raw_bytes.decode("utf-8"))
            if isinstance(parsed, dict):
                session_id = parsed.get("session_id")
                session_token = parsed.get("session_token")
    except Exception:  # noqa: BLE001
        pass

    if not session_id and not session_token:
        return {"status": "ended", "session_id": None, "note": "No active session specified."}

    api_base = settings.LIVEAVATAR_API_URL.rstrip("/")
    stop_url = f"{api_base}/v1/sessions/stop"
    headers: Dict[str, str] = {
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if session_token:
        headers["Authorization"] = f"Bearer {session_token}"
    elif _is_configured(settings.LIVEAVATAR_API_KEY):
        headers["X-API-KEY"] = settings.LIVEAVATAR_API_KEY

    body: Dict[str, Any] = {}
    if session_id:
        body["session_id"] = session_id

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=3.0)) as client:
            resp = await client.post(stop_url, headers=headers, json=body)
            logger.info("LiveAvatar stop session %s -> HTTP %s", session_id, resp.status_code)
    except Exception as exc:  # noqa: BLE001
        logger.warning("LiveAvatar stop session error (ignored): %s", exc)

    return {"status": "ended", "session_id": session_id}


# ── 3. POST /api/stt/deepgram-token ──────────────────────────────────────────


@router.post("/stt/deepgram-token")
async def create_deepgram_token():
    """
    Mint a short-lived Deepgram JWT access token server-side for Nova-2 en-IN streaming
    without exposing DEEPGRAM_API_KEY in client bundles or network responses.
    """
    if not _is_configured(settings.DEEPGRAM_API_KEY):
        raise HTTPException(
            status_code=503,
            detail={
                "message": "Deepgram STT is not configured on the backend. Set DEEPGRAM_API_KEY.",
                "configured": False,
                "missing_keys": ["DEEPGRAM_API_KEY"],
            },
        )

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=4.0)) as client:
            resp = await client.post(
                "https://api.deepgram.com/v1/auth/grant",
                headers={
                    "Authorization": f"Token {settings.DEEPGRAM_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={"ttl_seconds": 300},
            )
    except httpx.RequestError as exc:
        logger.error("Deepgram token request error: %s", exc)
        raise HTTPException(
            status_code=502,
            detail={"message": "Failed to reach Deepgram authentication service.", "configured": True},
        ) from exc

    if resp.status_code >= 400:
        err_preview = resp.text[:300]
        logger.error("Deepgram auth error %s: %s", resp.status_code, err_preview)
        raise HTTPException(
            status_code=502,
            detail={
                "message": f"Deepgram rejected ephemeral token request (HTTP {resp.status_code}).",
                "configured": True,
            },
        )

    data = resp.json()
    access_token = data.get("access_token")
    if not access_token:
        raise HTTPException(
            status_code=502,
            detail={"message": "Deepgram did not return access_token.", "configured": True},
        )

    return {
        "access_token": access_token,
        "expires_in": data.get("expires_in", 300),
        "ws_url": (
            "wss://api.deepgram.com/v1/listen"
            "?model=nova-2&language=en-IN&smart_format=true"
            "&interim_results=true&punctuate=true&utterance_end_ms=1000"
            "&encoding=linear16&sample_rate=16000"
        ),
    }


# ── 4. POST /api/interview/chat/completions ──────────────────────────────────


def _sse_chunk(
    completion_id: str,
    model_name: str,
    created_ts: int,
    delta: Dict[str, Any],
    finish_reason: Optional[str] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> str:
    payload: Dict[str, Any] = {
        "id": completion_id,
        "object": "chat.completion.chunk",
        "created": created_ts,
        "model": model_name,
        "choices": [
            {
                "index": 0,
                "delta": delta,
                "finish_reason": finish_reason,
            }
        ],
    }
    if extra is not None:
        payload["ashvance_meta"] = extra
    return f"data: {json.dumps(payload)}\n\n"


@router.post("/interview/chat/completions")
async def interview_chat_completions(
    payload: ChatCompletionsRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    OpenAI-compatible SSE Chat Completions bridge driving Ananya Sharma's spoken turns:
    - Streams natural <40-word responses without robotic filler phrases
    - Handles clarification requests immediately without grading/advancing question_order
    - Evaluates submitted answers concurrently and persists Interview + Candidate stage updates
    """
    if not has_real_llm_key():
        raise HTTPException(
            status_code=503,
            detail={
                "message": "No real LLM API key configured (set GEMINI_API_KEY or OPENAI_API_KEY).",
                "configured": False,
            },
        )

    candidate = await _resolve_candidate(
        db, candidate_id=payload.candidate_id, secure_token=payload.secure_token
    )

    q_result = await db.execute(
        select(Interview)
        .where(Interview.candidate_id == candidate.id)
        .order_by(Interview.question_order)
    )
    history = list(q_result.scalars().all())

    # Resolve latest spoken answer either from explicit answer_text or last user message
    user_text = (payload.answer_text or "").strip()
    if not user_text and payload.messages:
        for msg in reversed(payload.messages):
            if msg.role == "user" and msg.content.strip():
                user_text = msg.content.strip()
                break

    # Determine current unanswered question
    target_record: Optional[Interview] = None
    if payload.question_order is not None:
        target_record = next(
            (h for h in history if h.question_order == payload.question_order), None
        )
    if target_record is None:
        target_record = next((h for h in history if not h.answer), None)

    completion_id = f"chatcmpl-{uuid.uuid4().hex[:16]}"
    created_ts = int(time.time())
    model_name = payload.model or "ananya-sharma-interviewer"

    # If the interview is already completed, return a clean closing notice without creating extra rows
    if candidate.status == "COMPLETED":
        closing_msg = (
            f"Thank you, {candidate.name.split()[0]}. Your interview is already complete "
            "and your ASHVANCE TECH scorecard is ready."
        )
        closing_meta = {
            "candidate_id": candidate.id,
            "answered_question_order": None,
            "question_order": target_record.question_order if target_record else len(history),
            "stage": "closing",
            "clarification": False,
            "is_interview_complete": True,
            "spoken_text": closing_msg,
            "evaluation": None,
        }
        if payload.stream:
            async def _already_done_stream():
                yield _sse_chunk(completion_id, model_name, created_ts, delta={"role": "assistant"})
                yield _sse_chunk(completion_id, model_name, created_ts, delta={"content": closing_msg})
                yield _sse_chunk(
                    completion_id, model_name, created_ts, delta={}, finish_reason="stop", extra=closing_meta
                )
                yield "data: [DONE]\n\n"
            return StreamingResponse(_already_done_stream(), media_type="text/event-stream")
        return JSONResponse(
            {
                "id": completion_id,
                "object": "chat.completion",
                "created": created_ts,
                "model": model_name,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": closing_msg}, "finish_reason": "stop"}],
                "ashvance_meta": closing_meta,
            }
        )

    coding_enabled = is_coding_enabled_for_candidate(candidate)

    # If resuming with an existing unanswered question and no user_text, replay it without generating a duplicate
    if not user_text and not payload.coding_completed and target_record is not None and not target_record.answer:
        active_coding = (
            await get_active_coding_state(db, candidate)
            if (coding_enabled and target_record.stage == "coding")
            else None
        )
        existing_meta = {
            "candidate_id": candidate.id,
            "answered_question_order": None,
            "question_order": target_record.question_order,
            "stage": target_record.stage or candidate.current_stage or "greeting",
            "clarification": False,
            "is_interview_complete": False,
            "spoken_text": target_record.question,
            "evaluation": None,
            "coding_round": active_coding,
        }
        if payload.stream:
            async def _replay_stream():
                yield _sse_chunk(completion_id, model_name, created_ts, delta={"role": "assistant"})
                yield _sse_chunk(completion_id, model_name, created_ts, delta={"content": target_record.question})
                yield _sse_chunk(
                    completion_id, model_name, created_ts, delta={}, finish_reason="stop", extra=existing_meta
                )
                yield "data: [DONE]\n\n"
            return StreamingResponse(_replay_stream(), media_type="text/event-stream")
        return JSONResponse(
            {
                "id": completion_id,
                "object": "chat.completion",
                "created": created_ts,
                "model": model_name,
                "choices": [{"index": 0, "message": {"role": "assistant", "content": target_record.question}, "finish_reason": "stop"}],
                "ashvance_meta": existing_meta,
            }
        )

    is_opening_turn = not history and not user_text
    active_coding_now = (
        await get_active_coding_state(db, candidate)
        if (coding_enabled and not payload.coding_completed)
        else None
    )
    coding_in_progress = bool(
        active_coding_now
        and target_record is not None
        and target_record.stage == "coding"
        and not target_record.answer
        and bool(user_text)
        and not payload.coding_completed
    )
    clarification_mode = bool(
        (payload.clarification_only or is_clarification_request(user_text) or coding_in_progress)
        and target_record is not None
    )

    max_qs = getattr(settings, "QUESTIONS_PER_INTERVIEW", 12)
    answered_records = [h for h in history if h.answer]
    # Count how many answered questions exist once this answer is included
    projected_answered = len(answered_records)
    will_persist_answer = (
        bool(user_text)
        and not clarification_mode
        and not payload.coding_completed
        and target_record is not None
        and not target_record.answer
    )
    if will_persist_answer:
        projected_answered += 1

    is_closing = projected_answered >= max_qs and not clarification_mode

    # Build lightweight in-memory preview history for prompt grounding
    class _HistPreview:
        def __init__(self, question: str, answer: Optional[str]):
            self.question = question
            self.answer = answer

    preview_history = [
        _HistPreview(h.question, h.answer) for h in history
    ]
    if will_persist_answer and target_record is not None:
        for item in preview_history:
            if item.question == target_record.question and not item.answer:
                item.answer = user_text
                break

    stage_key, stage_display = compute_stage_for_turn(
        preview_history,
        is_coding_role=coding_enabled,
        enable_coding=coding_enabled,
    )
    if is_closing:
        stage_key = "closing"
        stage_display = "Interview Closing"

    # Load coding problem (if entering/in coding) or submitted coding solution (if coding just finished)
    coding_problem_ctx: Optional[Dict[str, Any]] = None
    coding_submission_ctx: Optional[Dict[str, Any]] = None
    if coding_in_progress and active_coding_now:
        coding_problem_ctx = active_coding_now.get("problem")
    elif stage_key == "coding" and coding_enabled and not is_closing:
        coding_problem_ctx = select_problem_for_candidate(candidate)

    if payload.coding_completed:
        if payload.coding_submission_id is not None:
            sub_res = await db.execute(
                select(CodingSubmission).where(
                    CodingSubmission.id == payload.coding_submission_id,
                    CodingSubmission.candidate_id == candidate.id,
                )
            )
            sub_row = sub_res.scalar_one_or_none()
        else:
            sub_res = await db.execute(
                select(CodingSubmission)
                .where(
                    CodingSubmission.candidate_id == candidate.id,
                    CodingSubmission.locked.is_(True),
                )
                .order_by(desc(CodingSubmission.id))
            )
            sub_row = sub_res.scalars().first()
        if sub_row is not None:
            coding_submission_ctx = serialize_coding_submission(sub_row)

    system_prompt = build_ananya_system_prompt(
        candidate=candidate,
        history=preview_history,
        stage_key=stage_key,
        stage_display=stage_display,
        clarification_mode=clarification_mode,
        current_question=target_record.question if target_record else None,
        is_closing=is_closing,
        coding_problem=coding_problem_ctx,
        coding_submission=coding_submission_ctx,
        coding_in_progress=coding_in_progress,
    )

    if is_opening_turn:
        turn_user_prompt = (
            f"Start the live video interview with {candidate.name} for {candidate.position or 'Software Engineer'}. "
            "Greet them warmly and ask your first opening question."
        )
    elif coding_in_progress:
        turn_user_prompt = (
            f'Candidate working in coding editor asked: "{user_text}". '
            "Help clarify their doubt briefly without writing the solution for them."
        )
    elif clarification_mode:
        turn_user_prompt = f'Candidate said: "{user_text}". Clarify your current question naturally.'
    elif payload.coding_completed and coding_submission_ctx:
        turn_user_prompt = (
            f"Candidate just submitted their {coding_submission_ctx.get('language')} solution for "
            f"\"{coding_submission_ctx.get('problem_title')}\" "
            f"({coding_submission_ctx.get('passed_cases')}/{coding_submission_ctx.get('total_cases')} tests passed). "
            "Acknowledge briefly and ask a contextual follow-up question about their actual submitted code."
        )
    elif is_closing:
        turn_user_prompt = (
            f'Candidate just gave their final answer: "{user_text}". '
            "Acknowledge briefly and deliver the warm closing remarks."
        )
    else:
        turn_user_prompt = (
            f'Candidate answered your question "{target_record.question if target_record else ""}": '
            f'"{user_text}". Respond naturally and ask the next {stage_key} question.'
        )

    turn_max_words = 58 if (stage_key == "coding" and not coding_in_progress and coding_problem_ctx) else 40

    # Launch answer evaluation concurrently so LLM voice streaming hits first token immediately
    eval_task: Optional[asyncio.Task] = None
    if will_persist_answer and target_record is not None:
        eval_task = asyncio.create_task(
            evaluate_answer(target_record.question, user_text)
        )

    candidate_id = candidate.id
    target_order = target_record.question_order if target_record else None

    async def _persist_turn_results(spoken_text: str) -> Dict[str, Any]:
        """Persist answer evaluation and next question safely in a dedicated DB session."""
        eval_data = {
            "technical_score": 5.0,
            "clarity_score": 5.0,
            "depth_score": 5.0,
            "communication_score": 5.0,
            "feedback": "",
        }
        if eval_task is not None:
            try:
                eval_data = await eval_task
            except Exception as exc:  # noqa: BLE001
                logger.error("Concurrent evaluation failed: %s", exc)

        coding_round_payload: Optional[Dict[str, Any]] = None

        async with _database.AsyncSessionLocal() as sdb:
            cand_res = await sdb.execute(select(Candidate).where(Candidate.id == candidate_id))
            cand_row = cand_res.scalar_one_or_none()
            hist_res = await sdb.execute(
                select(Interview)
                .where(Interview.candidate_id == candidate_id)
                .order_by(Interview.question_order)
            )
            hist_rows = list(hist_res.scalars().all())

            if will_persist_answer and target_order is not None:
                ans_row = next(
                    (r for r in hist_rows if r.question_order == target_order), None
                )
                if ans_row and not ans_row.answer:
                    ans_row.answer = user_text
                    ans_row.technical_score = float(eval_data.get("technical_score", 5.0))
                    ans_row.clarity_score = float(eval_data.get("clarity_score", 5.0))
                    ans_row.depth_score = float(eval_data.get("depth_score", 5.0))
                    ans_row.communication_score = float(eval_data.get("communication_score", 5.0))
                    ans_row.feedback = str(eval_data.get("feedback", ""))

            next_order_out: Optional[int] = target_order
            if not clarification_mode and not is_closing and spoken_text:
                next_order_out = (
                    max((r.question_order for r in hist_rows), default=0) + 1
                )
                sdb.add(
                    Interview(
                        candidate_id=candidate_id,
                        question_order=next_order_out,
                        question_type=stage_key,
                        stage=stage_key,
                        question=spoken_text,
                    )
                )

            if cand_row is not None:
                if is_closing:
                    cand_row.status = "COMPLETED"
                    cand_row.interview_end_time = datetime.now(timezone.utc)
                    answered_rows = [r for r in hist_rows if r.answer]
                    if answered_rows:
                        avg_t = sum((r.technical_score or 5.0) for r in answered_rows) / len(answered_rows)
                        avg_c = sum((r.clarity_score or 5.0) for r in answered_rows) / len(answered_rows)
                        avg_d = sum((r.depth_score or 5.0) for r in answered_rows) / len(answered_rows)
                        avg_m = sum((r.communication_score or 5.0) for r in answered_rows) / len(answered_rows)
                        cand_row.total_score = round((avg_t * 0.35 + avg_c * 0.25 + avg_d * 0.25 + avg_m * 0.15) * 10, 1)
                else:
                    if cand_row.status in (None, "NOT_STARTED"):
                        cand_row.status = "IN_PROGRESS"
                    if not cand_row.interview_start_time:
                        cand_row.interview_start_time = datetime.now(timezone.utc)
                    cand_row.current_stage = stage_key

            await sdb.commit()

            if (
                cand_row is not None
                and coding_enabled
                and stage_key == "coding"
                and not clarification_mode
                and not is_closing
            ):
                try:
                    coding_round_payload = await start_or_resume_coding_round(
                        db=sdb,
                        candidate=cand_row,
                        question_order=next_order_out,
                        problem_id=coding_problem_ctx["id"] if coding_problem_ctx else None,
                    )
                except Exception as coding_exc:  # noqa: BLE001
                    logger.warning("Failed to auto-start coding round safely: %s", coding_exc)
                    coding_round_payload = None
            elif coding_in_progress and active_coding_now:
                coding_round_payload = active_coding_now

        return {
            "candidate_id": candidate_id,
            "answered_question_order": target_order if will_persist_answer else None,
            "question_order": next_order_out,
            "stage": stage_key,
            "clarification": clarification_mode,
            "is_interview_complete": is_closing,
            "spoken_text": spoken_text,
            "evaluation": eval_data if will_persist_answer else None,
            "coding_round": coding_round_payload,
        }

    async def _generate_full_text_and_stream():
        # Buffer initial ~40 chars so banned opening fillers are never emitted in SSE deltas
        raw_buffer = ""
        emitted_len = 0
        opened_stream = False
        header_checked = False

        yield _sse_chunk(
            completion_id, model_name, created_ts, delta={"role": "assistant"}
        )
        opened_stream = True

        try:
            async for raw_token in stream_ananya_tokens(
                system_prompt=system_prompt,
                user_message=turn_user_prompt,
                temperature=payload.temperature,
                max_tokens=payload.max_tokens,
            ):
                raw_buffer += raw_token
                # Wait until initial opening phrase is resolved cleanly
                if not header_checked and len(raw_buffer) < 42:
                    continue
                header_checked = True
                sanitized_so_far = sanitize_spoken_turn(raw_buffer, max_words=turn_max_words)
                if len(sanitized_so_far) > emitted_len:
                    delta_text = sanitized_so_far[emitted_len:]
                    emitted_len = len(sanitized_so_far)
                    yield _sse_chunk(
                        completion_id,
                        model_name,
                        created_ts,
                        delta={"content": delta_text},
                    )
        except Exception as exc:  # noqa: BLE001
            logger.error("Ananya SSE streaming failed: %s", exc, exc_info=True)
            if eval_task is not None and not eval_task.done():
                eval_task.cancel()
            err_payload = {
                "error": {
                    "message": str(exc),
                    "type": "llm_stream_error",
                }
            }
            yield f"data: {json.dumps(err_payload)}\n\n"
            yield "data: [DONE]\n\n"
            return

        final_spoken = sanitize_spoken_turn(raw_buffer, max_words=turn_max_words)
        if not header_checked or len(final_spoken) > emitted_len:
            tail = final_spoken[emitted_len:]
            if tail:
                yield _sse_chunk(
                    completion_id,
                    model_name,
                    created_ts,
                    delta={"content": tail},
                )

        meta = await _persist_turn_results(final_spoken)
        if opened_stream:
            yield _sse_chunk(
                completion_id,
                model_name,
                created_ts,
                delta={},
                finish_reason="stop",
                extra=meta,
            )
        yield "data: [DONE]\n\n"

    if payload.stream:
        return StreamingResponse(
            _generate_full_text_and_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Non-streaming OpenAI Chat Completion mode
    raw_chunks: List[str] = []
    try:
        async for token in stream_ananya_tokens(
            system_prompt=system_prompt,
            user_message=turn_user_prompt,
            temperature=payload.temperature,
            max_tokens=payload.max_tokens,
        ):
            raw_chunks.append(token)
    except Exception as exc:  # noqa: BLE001
        if eval_task is not None and not eval_task.done():
            eval_task.cancel()
        raise HTTPException(
            status_code=503,
            detail={"message": f"LLM completion failed: {exc}", "configured": True},
        ) from exc

    final_spoken = sanitize_spoken_turn("".join(raw_chunks), max_words=turn_max_words)
    meta = await _persist_turn_results(final_spoken)
    return JSONResponse(
        {
            "id": completion_id,
            "object": "chat.completion",
            "created": created_ts,
            "model": model_name,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": final_spoken},
                    "finish_reason": "stop",
                }
            ],
            "ashvance_meta": meta,
        }
    )

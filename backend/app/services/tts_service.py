"""
TTS Service — Text-to-Speech using Google gTTS (free, reliable).
Returns MP3 audio bytes for a given text string.
Voice is configured to sound sweet and natural (female).
Used by the /tts endpoint to voice AI interview questions.
"""

import io
import re
import time
import uuid
import base64
import logging
import asyncio
from typing import List, Dict, Any
from app.config import settings

logger = logging.getLogger(__name__)


# ── Grapheme / Phoneme to Oculus-style Viseme Mapping ─────────────────────────
# Viseme codes: sil, PP, FF, TH, DD, kk, CH, SS, nn, RR, aa, E, ih, oh, ou
_DIGRAPH_VISEMES = [
    ("tion", ["CH", "aa", "nn"]),
    ("sion", ["CH", "aa", "nn"]),
    ("th", ["TH"]),
    ("sh", ["CH"]),
    ("ch", ["CH"]),
    ("ph", ["FF"]),
    ("wh", ["ou"]),
    ("qu", ["kk", "ou"]),
    ("ng", ["nn"]),
    ("oo", ["ou"]),
    ("ee", ["ih"]),
    ("ea", ["ih"]),
    ("oa", ["oh"]),
    ("ou", ["aa", "ou"]),
    ("ow", ["aa", "ou"]),
    ("ai", ["E", "ih"]),
    ("ay", ["E", "ih"]),
]

_CHAR_VISEME = {
    "p": "PP", "b": "PP", "m": "PP",
    "f": "FF", "v": "FF",
    "t": "DD", "d": "DD", "l": "DD",
    "k": "kk", "g": "kk", "c": "kk", "q": "kk", "x": "SS",
    "j": "CH",
    "s": "SS", "z": "SS",
    "n": "nn",
    "r": "RR",
    "a": "aa",
    "e": "E",
    "i": "ih", "y": "ih",
    "o": "oh",
    "u": "ou", "w": "ou",
    "h": "aa",
}

_DIGIT_WORDS = {
    "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four",
    "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine",
}


def _word_to_visemes(word: str) -> List[str]:
    """Convert an English word or number token into an ordered list of viseme codes."""
    clean = re.sub(r"[^a-zA-Z0-9]", "", word).lower()
    if not clean:
        return []

    # Expand digits so numbers lip-sync naturally
    expanded = "".join(_DIGIT_WORDS.get(ch, ch) for ch in clean)
    visemes: List[str] = []
    i = 0
    while i < len(expanded):
        matched = False
        for digraph, seq in _DIGRAPH_VISEMES:
            if expanded.startswith(digraph, i):
                for v in seq:
                    if not visemes or visemes[-1] != v:
                        visemes.append(v)
                i += len(digraph)
                matched = True
                break
        if matched:
            continue
        ch = expanded[i]
        v = _CHAR_VISEME.get(ch)
        if v and (not visemes or visemes[-1] != v):
            visemes.append(v)
        i += 1
    return visemes or ["aa"]


def _estimate_mp3_duration_ms(audio_bytes: bytes, text: str) -> int:
    """Estimate MP3 duration in ms from byte size (gTTS ~32-64kbps) or word count."""
    word_count = max(1, len(text.split()))
    text_est_ms = int((word_count / 2.65) * 1000) + 250
    if audio_bytes and len(audio_bytes) > 512:
        # gTTS typically encodes at 32 kbps (4000 bytes/sec)
        byte_est_ms = int((len(audio_bytes) / 4000.0) * 1000)
        # Blend if reasonable
        if 400 <= byte_est_ms <= 90000:
            return byte_est_ms
    return max(800, text_est_ms)


def build_viseme_timeline(text: str, total_duration_ms: int) -> List[Dict[str, Any]]:
    """
    Build a timed viseme sequence across the spoken sentence,
    allocating weighted durations to phonemes and punctuation pauses.
    """
    tokens = re.findall(r"[A-Za-z0-9']+|[.,!?;:\-]", text)
    if not tokens:
        return [{"time_ms": 0, "duration_ms": max(300, total_duration_ms), "viseme": "sil", "word": ""}]

    raw_units: List[Dict[str, Any]] = []
    for tok in tokens:
        if tok in (",", ";", ":", "-"):
            raw_units.append({"viseme": "sil", "weight": 2.2, "word": ""})
        elif tok in (".", "!", "?"):
            raw_units.append({"viseme": "sil", "weight": 3.8, "word": ""})
        else:
            vis_list = _word_to_visemes(tok)
            for idx, v in enumerate(vis_list):
                # Vowels hold slightly longer than consonants
                w = 1.35 if v in ("aa", "E", "ih", "oh", "ou") else 0.9
                raw_units.append({"viseme": v, "weight": w, "word": tok if idx == 0 else ""})
            raw_units.append({"viseme": "sil", "weight": 0.35, "word": ""})

    total_weight = sum(u["weight"] for u in raw_units) or 1.0
    timeline: List[Dict[str, Any]] = []
    cursor = 0.0
    for u in raw_units:
        dur = max(30, int(round((u["weight"] / total_weight) * total_duration_ms)))
        timeline.append({
            "time_ms": int(round(cursor)),
            "duration_ms": dur,
            "viseme": u["viseme"],
            "word": u["word"],
        })
        cursor += (u["weight"] / total_weight) * total_duration_ms

    return timeline


async def synthesize_speech(text: str) -> bytes:
    """
    Convert text to speech audio (MP3 bytes).
    Primary: gTTS (Google Text-to-Speech, free, reliable female voice)
    Fallback: Returns empty bytes if both fail.
    """

    def _gtts_synthesize(text: str) -> bytes:
        """Synchronous gTTS call — runs in thread pool."""
        from gtts import gTTS
        tts = gTTS(
            text=text,
            lang="en",
            tld="co.uk",   # British English — sounds sweeter and more professional
            slow=False,
        )
        buf = io.BytesIO()
        tts.write_to_fp(buf)
        buf.seek(0)
        return buf.read()

    # Run synchronous gTTS in a thread pool to avoid blocking the event loop
    try:
        audio_bytes = await asyncio.to_thread(_gtts_synthesize, text)
        logger.info(f"TTS synthesized {len(audio_bytes)} bytes for text: {text[:60]}...")
        return audio_bytes
    except Exception as e:
        logger.error(f"gTTS synthesis failed: {e}", exc_info=True)
        # Try Gemini TTS if gTTS fails
        return await _gemini_tts_fallback(text)


async def _gemini_tts_fallback(text: str) -> bytes:
    """
    Fallback TTS using Google Gemini Live API.
    Uses the 'Aoede' voice preset (sweet, natural female voice).
    """
    try:
        import google.generativeai as genai
        genai.configure(api_key=settings.GEMINI_API_KEY)

        def _do_gemini_tts():
            # Gemini TTS via multimodal generation
            # Note: This uses the experimental TTS capability
            model = genai.GenerativeModel("gemini-2.5-flash")
            # Since Gemini doesn't have a direct TTS API in the SDK yet,
            # we use the generate_content with audio output request
            response = model.generate_content(
                f"Please speak this text naturally with a warm, professional female voice: {text}",
                generation_config={"response_modalities": ["AUDIO"]}
            )
            # Extract audio from response if available
            if hasattr(response, 'candidates') and response.candidates:
                for part in response.candidates[0].content.parts:
                    if hasattr(part, 'inline_data') and part.inline_data.mime_type.startswith("audio"):
                        return part.inline_data.data
            return None

        result = await asyncio.to_thread(_do_gemini_tts)
        if result:
            logger.info("Gemini TTS fallback succeeded.")
            return result
    except Exception as e:
        logger.error(f"Gemini TTS fallback failed: {e}")

    # Final fallback: return empty bytes (frontend will use Web Speech API)
    logger.warning("All TTS methods failed — returning empty bytes. Frontend will use Web Speech API.")
    return b""


async def synthesize_speech_with_visemes(text: str) -> Dict[str, Any]:
    """
    Generate TTS MP3 audio together with a phoneme-viseme timeline and latency metrics.
    """
    t0 = time.perf_counter()
    speech_session_id = str(uuid.uuid4())
    audio_bytes = await synthesize_speech(text)
    tts_latency_ms = int(round((time.perf_counter() - t0) * 1000))
    duration_ms = _estimate_mp3_duration_ms(audio_bytes, text)
    visemes = build_viseme_timeline(text, duration_ms)
    audio_b64 = base64.b64encode(audio_bytes).decode("ascii") if audio_bytes else ""

    logger.info(
        f"[TTS_VISEME] session={speech_session_id[:8]} latency_ms={tts_latency_ms} "
        f"duration_ms={duration_ms} visemes={len(visemes)} audio_bytes={len(audio_bytes)}"
    )
    return {
        "speech_session_id": speech_session_id,
        "text": text,
        "audio_base64": audio_b64,
        "mime_type": "audio/mpeg",
        "duration_ms": duration_ms,
        "tts_latency_ms": tts_latency_ms,
        "visemes": visemes,
    }

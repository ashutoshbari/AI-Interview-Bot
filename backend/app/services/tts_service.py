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


def build_viseme_timeline_from_words(
    word_boundaries: List[Dict[str, Any]],
    total_duration_ms: int,
) -> List[Dict[str, Any]]:
    """
    Build an exact phoneme-viseme timeline anchored to neural WordBoundary timestamps.
    Places `sil` gaps in exact inter-word / sentence pauses so lip movement never drifts.
    """
    if not word_boundaries:
        return []

    timeline: List[Dict[str, Any]] = []
    cursor_ms = 0

    for wb in word_boundaries:
        w_start = int(wb["time_ms"])
        w_dur = max(40, int(wb["duration_ms"]))
        word = wb["text"]

        if w_start > cursor_ms + 25:
            timeline.append({
                "time_ms": cursor_ms,
                "duration_ms": w_start - cursor_ms,
                "viseme": "sil",
                "word": "",
            })

        vis_list = _word_to_visemes(word)
        weights = [1.35 if v in ("aa", "E", "ih", "oh", "ou") else 0.9 for v in vis_list]
        total_w = sum(weights) or 1.0
        local_cursor = float(w_start)

        for idx, (v, weight) in enumerate(zip(vis_list, weights)):
            v_dur = max(25, int(round((weight / total_w) * w_dur)))
            timeline.append({
                "time_ms": int(round(local_cursor)),
                "duration_ms": v_dur,
                "viseme": v,
                "word": word if idx == 0 else "",
            })
            local_cursor += (weight / total_w) * w_dur

        cursor_ms = w_start + w_dur

    if total_duration_ms > cursor_ms + 20:
        timeline.append({
            "time_ms": cursor_ms,
            "duration_ms": total_duration_ms - cursor_ms,
            "viseme": "sil",
            "word": "",
        })

    return timeline


_PRONUNCIATION_DICT = [
    (r"\bASHVANCE TECH\b", "Ashvance Tech"),
    (r"\bASHVANCE\b", "Ashvance"),
    (r"\bYOLOv8\b", "Yolo v 8"),
    (r"\bYOLOv5\b", "Yolo v 5"),
    (r"\bFastAPI\b", "Fast A P I"),
    (r"\bPostgreSQL\b", "Postgres Q L"),
    (r"\bSQLite\b", "S Q Lite"),
    (r"\bSQL\b", "S Q L"),
    (r"\bCI/CD\b", "C I C D"),
    (r"\bgRPC\b", "g R P C"),
    (r"\bJWT\b", "J W T"),
    (r"\bOAuth\b", "O Auth"),
    (r"\bAPI\b", "A P I"),
    (r"\bREST\b", "Rest"),
    (r"\bLLM\b", "L L M"),
    (r"\bSTT\b", "speech to text"),
    (r"\bTTS\b", "text to speech"),
    (r"\bNLP\b", "N L P"),
    (r"\bGPU\b", "G P U"),
]


def _prepare_spoken_text(text: str) -> str:
    """Normalize technical terms and acronyms for natural Indian English neural speech."""
    spoken = text.strip()
    for pattern, repl in _PRONUNCIATION_DICT:
        spoken = re.sub(pattern, repl, spoken)
    return spoken


async def _edge_tts_synthesize(text: str) -> tuple[bytes, List[Dict[str, Any]]]:
    """
    Synthesize natural Indian English female neural speech via edge-tts
    and capture exact WordBoundary timestamps for lip-sync.
    """
    import edge_tts

    voice = getattr(settings, "TTS_VOICE", "en-IN-NeerjaExpressiveNeural") or "en-IN-NeerjaExpressiveNeural"
    rate = getattr(settings, "TTS_RATE", "-4%") or "-4%"
    spoken_text = _prepare_spoken_text(text)
    comm = edge_tts.Communicate(spoken_text, voice, rate=rate, boundary="WordBoundary")

    audio_buf = bytearray()
    word_boundaries: List[Dict[str, Any]] = []
    async for chunk in comm.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_buf.extend(chunk["data"])
        elif ctype == "WordBoundary":
            word_boundaries.append({
                "time_ms": int(chunk["offset"]) // 10000,
                "duration_ms": int(chunk["duration"]) // 10000,
                "text": chunk.get("text", ""),
            })

    return bytes(audio_buf), word_boundaries


async def synthesize_speech(text: str) -> bytes:
    """
    Convert text to speech audio (MP3 bytes).
    Primary: edge-tts neural female voice (en-IN-NeerjaExpressiveNeural)
    Fallback: gTTS -> Gemini TTS -> empty bytes (Web Speech API)
    """
    try:
        audio_bytes, _ = await asyncio.wait_for(_edge_tts_synthesize(text), timeout=12.0)
        if audio_bytes:
            logger.info(f"[TTS] edge-tts synthesized {len(audio_bytes)} bytes for: {text[:60]}...")
            return audio_bytes
    except Exception as e:
        logger.warning(f"[TTS] edge-tts failed ({type(e).__name__}: {e}); falling back to gTTS")

    def _gtts_synthesize(txt: str) -> bytes:
        from gtts import gTTS
        tts = gTTS(text=txt, lang="en", tld="co.uk", slow=False)
        buf = io.BytesIO()
        tts.write_to_fp(buf)
        buf.seek(0)
        return buf.read()

    try:
        audio_bytes = await asyncio.to_thread(_gtts_synthesize, text)
        logger.info(f"[TTS] gTTS fallback synthesized {len(audio_bytes)} bytes for: {text[:60]}...")
        return audio_bytes
    except Exception as e:
        logger.error(f"gTTS synthesis failed: {e}", exc_info=True)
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
    Generate natural neural TTS MP3 audio together with exact WordBoundary-anchored
    phoneme-viseme timeline and latency metrics.
    """
    t0 = time.perf_counter()
    speech_session_id = str(uuid.uuid4())
    audio_bytes = b""
    word_boundaries: List[Dict[str, Any]] = []

    try:
        audio_bytes, word_boundaries = await asyncio.wait_for(_edge_tts_synthesize(text), timeout=12.0)
    except Exception as e:
        logger.warning(f"[TTS_VISEME] edge-tts failed ({type(e).__name__}: {e}); falling back to gTTS")

    if not audio_bytes:
        audio_bytes = await synthesize_speech(text)

    tts_latency_ms = int(round((time.perf_counter() - t0) * 1000))

    if word_boundaries:
        last_wb = word_boundaries[-1]
        wb_end_ms = int(last_wb["time_ms"]) + int(last_wb["duration_ms"]) + 200
        duration_ms = max(wb_end_ms, _estimate_mp3_duration_ms(audio_bytes, text))
        visemes = build_viseme_timeline_from_words(word_boundaries, duration_ms)
    else:
        duration_ms = _estimate_mp3_duration_ms(audio_bytes, text)
        visemes = build_viseme_timeline(text, duration_ms)

    audio_b64 = base64.b64encode(audio_bytes).decode("ascii") if audio_bytes else ""

    logger.info(
        f"[TTS_VISEME] session={speech_session_id[:8]} latency_ms={tts_latency_ms} "
        f"duration_ms={duration_ms} visemes={len(visemes)} words={len(word_boundaries)} audio_bytes={len(audio_bytes)}"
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

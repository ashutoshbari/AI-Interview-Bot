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
    """Estimate audio duration in ms from WAV header, 48kbps MP3 size, or word count."""
    if audio_bytes and len(audio_bytes) > 44 and audio_bytes[:4] == b"RIFF":
        byte_rate = int.from_bytes(audio_bytes[28:32], "little")
        data_size = len(audio_bytes) - 44
        if byte_rate > 0:
            return max(400, int((data_size / float(byte_rate)) * 1000))

    word_count = max(1, len(text.split()))
    text_est_ms = int((word_count / 2.65) * 1000) + 250
    if audio_bytes and len(audio_bytes) > 512:
        # edge-tts outputs 24kHz 48kbps MP3 (~6000 bytes/sec)
        byte_est_ms = int((len(audio_bytes) / 6000.0) * 1000)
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
    (r"\bNext\.js\b", "Next J S"),
    (r"\bNode\.js\b", "Node J S"),
    (r"\bReact\.js\b", "React J S"),
    (r"\bVue\.js\b", "Vue J S"),
    (r"\bExpress\.js\b", "Express J S"),
    (r"\bTypeScript\b", "Type Script"),
    (r"(?<!\w)C\+\+(?!\w)", "C plus plus"),
    (r"(?<!\w)C#(?!\w)", "C sharp"),
    (r"\bYOLOv8\b", "Yolo v 8"),
    (r"\bYOLOv5\b", "Yolo v 5"),
    (r"\bFastAPI\b", "Fast A P I"),
    (r"\bPostgreSQL\b", "Postgres Q L"),
    (r"\bMySQL\b", "My S Q L"),
    (r"\bNoSQL\b", "No S Q L"),
    (r"\bGraphQL\b", "Graph Q L"),
    (r"\bSQLite\b", "S Q Lite"),
    (r"\bSQL\b", "S Q L"),
    (r"\bUI/UX\b", "U I and U X"),
    (r"\bCI/CD\b", "C I C D"),
    (r"\bgRPC\b", "g R P C"),
    (r"\bJWT\b", "J W T"),
    (r"\bOAuth\b", "O Auth"),
    (r"\bAPI\b", "A P I"),
    (r"\bAPIs\b", "A P I s"),
    (r"\bREST\b", "Rest"),
    (r"\bLLM\b", "L L M"),
    (r"\bLLMs\b", "L L Ms"),
    (r"\bSTT\b", "speech to text"),
    (r"\bTTS\b", "text to speech"),
    (r"\bNLP\b", "N L P"),
    (r"\bGPU\b", "G P U"),
    (r"\bCPU\b", "C P U"),
    (r"\bAWS\b", "A W S"),
    (r"\bGCP\b", "G C P"),
    (r"\bK8s\b", "Kubernetes"),
    (r"\bDevOps\b", "Dev Ops"),
    (r"\bCRUD\b", "Crud"),
    (r"\bORM\b", "O R M"),
    (r"\bSDK\b", "S D K"),
    (r"\bCLI\b", "C L I"),
    (r"\bDOM\b", "dom"),
    (r"\bJSON\b", "Jason"),
    (r"\bYAML\b", "Yamel"),
    (r"\bHTTP\b", "H T T P"),
    (r"\bHTTPS\b", "H T T P S"),
    (r"\bTCP\b", "T C P"),
    (r"\bUDP\b", "U D P"),
    (r"\bDNS\b", "D N S"),
    (r"\bRAG\b", "Rag"),
    (r"\bUI\b", "U I"),
    (r"\bUX\b", "U X"),
    (r"\bAI\b", "A I"),
    (r"\bML\b", "M L"),
    (r"(?<!\w)O\(n log n\)", "big O of n log n"),
    (r"(?<!\w)O\(log n\)", "big O of log n"),
    (r"(?<!\w)O\(n\^2\)", "big O of n squared"),
    (r"(?<!\w)O\(n\)", "big O of n"),
    (r"(?<!\w)O\(1\)", "big O of 1"),
]


def _prepare_spoken_text(text: str) -> str:
    """Normalize technical terms, punctuation pauses, and acronyms for natural speech."""
    spoken = text.strip()
    spoken = spoken.replace("—", ", ").replace("–", ", ")
    for pattern, repl in _PRONUNCIATION_DICT:
        spoken = re.sub(pattern, repl, spoken)
    spoken = re.sub(r"\s+", " ", spoken).strip()
    return spoken


def _pcm16_to_wav(pcm_bytes: bytes, sample_rate: int = 24000, channels: int = 1) -> bytes:
    """Wrap raw signed 16-bit little-endian PCM samples in a standard RIFF WAV header."""
    byte_rate = sample_rate * channels * 2
    block_align = channels * 2
    data_size = len(pcm_bytes)
    riff_size = 36 + data_size
    header = (
        b"RIFF"
        + riff_size.to_bytes(4, "little")
        + b"WAVEfmt "
        + (16).to_bytes(4, "little")
        + (1).to_bytes(2, "little")
        + channels.to_bytes(2, "little")
        + sample_rate.to_bytes(4, "little")
        + byte_rate.to_bytes(4, "little")
        + block_align.to_bytes(2, "little")
        + (16).to_bytes(2, "little")
        + b"data"
        + data_size.to_bytes(4, "little")
    )
    return header + pcm_bytes


async def _edge_tts_synthesize(
    text: str, voice_override: str | None = None
) -> tuple[bytes, List[Dict[str, Any]]]:
    """
    Synthesize natural Indian English female neural speech via edge-tts
    and capture exact WordBoundary timestamps for lip-sync.
    """
    import edge_tts

    voice = voice_override or getattr(settings, "TTS_VOICE", "en-IN-NeerjaExpressiveNeural") or "en-IN-NeerjaExpressiveNeural"
    rate = getattr(settings, "TTS_RATE", "-2%") or "-2%"
    spoken_text = _prepare_spoken_text(text)
    comm = edge_tts.Communicate(
        spoken_text,
        voice,
        rate=rate,
        boundary="WordBoundary",
        connect_timeout=6,
        receive_timeout=8,
    )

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


async def _gemini_tts_fallback(text: str) -> tuple[bytes, str]:
    """
    Studio-quality female neural fallback TTS using Gemini 2.5 Flash TTS ('Aoede' voice).
    Returns (wav_bytes, 'audio/wav') or (b'', '').
    """
    api_key = (getattr(settings, "GEMINI_API_KEY", "") or "").strip()
    if not api_key or api_key.startswith("your_") or api_key == "YOUR_GEMINI_API_KEY_HERE":
        return b"", ""

    import httpx

    spoken_text = _prepare_spoken_text(text)
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash-preview-tts:generateContent?key={api_key}"
    )
    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "text": (
                            "Speak clearly in a warm, natural, conversational Indian-English "
                            f"female interviewer tone without adding extra words: {spoken_text}"
                        )
                    }
                ]
            }
        ],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": "Aoede"}
                }
            },
        },
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=5.0)) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            logger.warning(f"[TTS] Gemini TTS returned HTTP {resp.status_code}")
            return b"", ""

        data = resp.json()
        parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
        for part in parts:
            inline = part.get("inlineData") or part.get("inline_data")
            if not inline or not inline.get("data"):
                continue
            mime = str(inline.get("mimeType") or inline.get("mime_type") or "")
            raw = base64.b64decode(inline["data"])
            if not raw:
                continue
            if "L16" in mime or "pcm" in mime.lower():
                rate_match = re.search(r"rate=(\d+)", mime)
                sample_rate = int(rate_match.group(1)) if rate_match else 24000
                return _pcm16_to_wav(raw, sample_rate=sample_rate), "audio/wav"
            return raw, mime or "audio/mpeg"
    except Exception as e:
        logger.warning(f"[TTS] Gemini TTS fallback failed: {type(e).__name__}: {e}")

    return b"", ""


async def _synthesize_neural_audio(text: str) -> tuple[bytes, List[Dict[str, Any]], str]:
    """
    Synthesize high-quality female interviewer speech with resilient neural fallback:
    1. edge-tts primary voice (en-IN-NeerjaExpressiveNeural)
    2. edge-tts reliable backups (en-IN-NeerjaNeural, en-US-AvaMultilingualNeural)
    3. Gemini 2.5 Flash Preview TTS (Aoede studio neural voice -> WAV)
    4. Emergency gTTS Indian English (co.in)
    """
    primary_voice = getattr(settings, "TTS_VOICE", "en-IN-NeerjaExpressiveNeural") or "en-IN-NeerjaExpressiveNeural"
    candidate_voices: List[str] = []
    for v in (primary_voice, "en-IN-NeerjaNeural", "en-US-AvaMultilingualNeural"):
        if v and v not in candidate_voices:
            candidate_voices.append(v)

    for voice in candidate_voices:
        try:
            audio_bytes, word_boundaries = await asyncio.wait_for(
                _edge_tts_synthesize(text, voice_override=voice), timeout=9.0
            )
            if audio_bytes:
                logger.info(
                    f"[TTS] edge-tts ({voice}) synthesized {len(audio_bytes)} bytes for: {text[:60]}..."
                )
                return audio_bytes, word_boundaries, "audio/mpeg"
        except Exception as e:
            logger.warning(f"[TTS] edge-tts ({voice}) failed ({type(e).__name__}: {e})")

    gem_bytes, gem_mime = await _gemini_tts_fallback(text)
    if gem_bytes:
        logger.info(f"[TTS] Gemini TTS (Aoede) synthesized {len(gem_bytes)} bytes ({gem_mime})")
        return gem_bytes, [], gem_mime

    def _gtts_synthesize(txt: str) -> bytes:
        from gtts import gTTS
        spoken = _prepare_spoken_text(txt)
        tld = getattr(settings, "TTS_TLD", "co.in") or "co.in"
        tts = gTTS(text=spoken, lang="en", tld=tld, slow=False)
        buf = io.BytesIO()
        tts.write_to_fp(buf)
        buf.seek(0)
        return buf.read()

    try:
        audio_bytes = await asyncio.to_thread(_gtts_synthesize, text)
        logger.info(f"[TTS] gTTS fallback synthesized {len(audio_bytes)} bytes")
        return audio_bytes, [], "audio/mpeg"
    except Exception as e:
        logger.error(f"All TTS providers failed: {e}", exc_info=True)
        return b"", [], "audio/mpeg"


async def synthesize_speech(text: str) -> bytes:
    """Convert text to natural female speech audio bytes (MP3 or WAV)."""
    audio_bytes, _, _ = await _synthesize_neural_audio(text)
    return audio_bytes


async def synthesize_speech_with_visemes(text: str) -> Dict[str, Any]:
    """
    Generate natural neural TTS audio together with exact WordBoundary-anchored
    phoneme-viseme timeline and latency metrics.
    """
    t0 = time.perf_counter()
    speech_session_id = str(uuid.uuid4())
    audio_bytes, word_boundaries, mime_type = await _synthesize_neural_audio(text)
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
        f"duration_ms={duration_ms} mime={mime_type} visemes={len(visemes)} "
        f"words={len(word_boundaries)} audio_bytes={len(audio_bytes)}"
    )
    return {
        "speech_session_id": speech_session_id,
        "text": text,
        "audio_base64": audio_b64,
        "mime_type": mime_type,
        "duration_ms": duration_ms,
        "tts_latency_ms": tts_latency_ms,
        "visemes": visemes,
    }

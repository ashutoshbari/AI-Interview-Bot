"""
CodeExecutionService (Module 8 Upgrade).
Executes candidate code exclusively in an external sandboxed runner (Judge0 CE / RapidAPI / CODE_RUNNER_URL).
SECURITY: Never executes untrusted candidate code directly on the application host.
Enforces timeouts, memory limits, disabled network access, and per-candidate rate limiting.
"""

import asyncio
import base64
import json
import logging
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, List, Optional

import httpx

from app.config import settings
from app.services.coding_questions import (
    LANGUAGE_METADATA,
    SUPPORTED_LANGUAGES,
    build_execution_source,
)

logger = logging.getLogger(__name__)

# In-memory sliding-window rate limiter (key -> timestamps)
_RATE_WINDOW: Dict[str, Deque[float]] = defaultdict(deque)


def check_execution_rate_limit(rate_key: str) -> Optional[str]:
    """Return an error message if rate limit exceeded, else None."""
    limit = max(5, int(getattr(settings, "CODE_RATE_LIMIT_PER_MIN", 25)))
    now = time.time()
    q = _RATE_WINDOW[rate_key]
    while q and now - q[0] > 60.0:
        q.popleft()
    if len(q) >= limit:
        return f"Rate limit reached ({limit} runs/minute). Please wait a few seconds before running again."
    q.append(now)
    return None


def _b64_encode(text: str) -> str:
    return base64.b64encode((text or "").encode("utf-8")).decode("ascii")


def _b64_decode(val: Optional[str]) -> str:
    if not val:
        return ""
    try:
        return base64.b64decode(val).decode("utf-8", errors="replace")
    except Exception:
        return str(val)


def normalize_output(text: str) -> str:
    """Normalize stdout for fair comparison (line endings, outer whitespace, JSON array spacing)."""
    lines = [ln.strip() for ln in (text or "").replace("\r\n", "\n").split("\n")]
    joined = "\n".join(ln for ln in lines if ln != "")
    if joined.startswith("[") and joined.endswith("]"):
        try:
            parsed = json.loads(joined)
            return json.dumps(parsed, separators=(",", ":"))
        except Exception:
            pass
    return joined


async def _execute_via_judge0(
    language: str,
    source_code: str,
    stdin_data: str = "",
) -> Dict[str, Any]:
    """Dispatch single execution to Judge0 (CE or RapidAPI) with strict sandbox limits."""
    meta = LANGUAGE_METADATA.get(language)
    if not meta:
        return {
            "sandbox_available": False,
            "status": "unsupported_language",
            "stdout": "",
            "stderr": f"Unsupported language: {language}",
            "compile_error": "",
            "time_ms": None,
            "memory_kb": None,
        }

    base_url = (getattr(settings, "JUDGE0_API_URL", "") or "https://ce.judge0.com").strip().rstrip("/")
    if not base_url:
        return {
            "sandbox_available": False,
            "status": "sandbox_unconfigured",
            "stdout": "",
            "stderr": "Sandbox execution service URL is not configured.",
            "compile_error": "",
            "time_ms": None,
            "memory_kb": None,
        }

    headers: Dict[str, str] = {"Content-Type": "application/json"}
    j0_key = (getattr(settings, "JUDGE0_API_KEY", "") or "").strip()
    j0_host = (getattr(settings, "JUDGE0_API_HOST", "") or "").strip()
    if j0_key:
        headers["X-RapidAPI-Key"] = j0_key
        if j0_host:
            headers["X-RapidAPI-Host"] = j0_host

    cpu_limit = min(10.0, float(getattr(settings, "CODE_EXECUTION_TIMEOUT_SEC", 8.0)))
    mem_limit = int(getattr(settings, "CODE_MEMORY_LIMIT_KB", 262144))

    payload = {
        "language_id": meta["judge0_id"],
        "source_code": _b64_encode(source_code),
        "stdin": _b64_encode(stdin_data),
        "cpu_time_limit": cpu_limit,
        "wall_time_limit": min(15.0, cpu_limit + 4.0),
        "memory_limit": mem_limit,
        "enable_network": False,
    }

    data: Dict[str, Any] = {}
    last_exc: Optional[Exception] = None
    attempts = 1 if "127.0.0.1" in base_url or "localhost" in base_url else 2

    for attempt in range(attempts):
        try:
            transport = (
                httpx.AsyncHTTPTransport(local_address="0.0.0.0")
                if "ce.judge0.com" in base_url
                else None
            )
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(22.0, connect=8.0),
                transport=transport,
            ) as client:
                resp = await client.post(
                    f"{base_url}/submissions?base64_encoded=true&wait=true",
                    headers=headers,
                    json=payload,
                )
                if resp.status_code == 429:
                    return {
                        "sandbox_available": False,
                        "status": "sandbox_rate_limited",
                        "stdout": "",
                        "stderr": "Execution sandbox is temporarily busy. Please retry in a moment.",
                        "compile_error": "",
                        "time_ms": None,
                        "memory_kb": None,
                    }
                if resp.status_code >= 400:
                    return {
                        "sandbox_available": False,
                        "status": "sandbox_http_error",
                        "stdout": "",
                        "stderr": f"Sandbox returned HTTP {resp.status_code}.",
                        "compile_error": "",
                        "time_ms": None,
                        "memory_kb": None,
                    }
                data = resp.json()

                # Poll briefly if Judge0 returned In Queue (1) or Processing (2)
                token = data.get("token")
                status_id = (data.get("status") or {}).get("id")
                polls = 0
                while token and status_id in (1, 2) and polls < 6:
                    await asyncio.sleep(0.8)
                    polls += 1
                    poll_resp = await client.get(
                        f"{base_url}/submissions/{token}?base64_encoded=true",
                        headers=headers,
                    )
                    if poll_resp.status_code < 300:
                        data = poll_resp.json()
                        status_id = (data.get("status") or {}).get("id")
                    else:
                        break
                last_exc = None
                break

        except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError) as exc:
            last_exc = exc
            logger.warning("Judge0 sandbox request attempt %d failed (%s): %s", attempt + 1, type(exc).__name__, exc)
            if attempt + 1 < attempts:
                await asyncio.sleep(0.6)
                continue
        except Exception as exc:
            logger.error("Unexpected Judge0 sandbox error: %s", exc, exc_info=True)
            return {
                "sandbox_available": False,
                "status": "sandbox_error",
                "stdout": "",
                "stderr": f"Sandbox error: {type(exc).__name__}",
                "compile_error": "",
                "time_ms": None,
                "memory_kb": None,
            }

    if last_exc is not None:
        return {
            "sandbox_available": False,
            "status": "sandbox_unreachable",
            "stdout": "",
            "stderr": f"Sandbox unreachable ({type(last_exc).__name__}). Check network connectivity and retry.",
            "compile_error": "",
            "time_ms": None,
            "memory_kb": None,
        }

    status_obj = data.get("status") or {}
    status_id = int(status_obj.get("id") or 0)
    status_desc = str(status_obj.get("description") or "Unknown")

    stdout = _b64_decode(data.get("stdout"))
    stderr = _b64_decode(data.get("stderr"))
    compile_output = _b64_decode(data.get("compile_output"))
    msg = _b64_decode(data.get("message")) if data.get("message") else ""

    time_s = data.get("time")
    time_ms = round(float(time_s) * 1000.0, 2) if time_s is not None else None
    memory_kb = int(data["memory"]) if data.get("memory") is not None else None

    if status_id == 6:
        exec_status = "compilation_error"
    elif status_id == 5:
        exec_status = "time_limit_exceeded"
        stderr = stderr or "Time Limit Exceeded"
        compile_output = ""
    elif status_id in (7, 8, 9, 10, 11, 12, 13, 14):
        exec_status = "runtime_error"
        compile_output = ""
        if msg and not stderr:
            stderr = msg
    elif status_id == 3:
        exec_status = "accepted"
        compile_output = ""
    else:
        exec_status = status_desc.lower().replace(" ", "_")
        if status_id != 6:
            compile_output = ""

    return {
        "sandbox_available": True,
        "status": exec_status,
        "status_description": status_desc,
        "stdout": stdout.rstrip("\n"),
        "stderr": stderr.strip(),
        "compile_error": compile_output.strip(),
        "time_ms": time_ms,
        "memory_kb": memory_kb,
    }


async def _execute_via_custom_runner(
    language: str,
    source_code: str,
    stdin_data: str = "",
) -> Dict[str, Any]:
    """Dispatch execution to custom CODE_RUNNER_URL if explicitly configured."""
    runner_url = (settings.CODE_RUNNER_URL or "").strip()
    headers = {"Content-Type": "application/json"}
    if settings.CODE_RUNNER_API_KEY:
        headers["Authorization"] = f"Bearer {settings.CODE_RUNNER_API_KEY}"

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(
                runner_url,
                headers=headers,
                json={"language": language, "source_code": source_code, "stdin": stdin_data},
            )
            if 200 <= resp.status_code < 300:
                raw = resp.json()
                stderr = str(raw.get("stderr") or "")
                compile_err = str(raw.get("compile_error") or raw.get("compile_output") or "")
                status = "accepted"
                if compile_err:
                    status = "compilation_error"
                elif stderr or raw.get("exit_code", 0) != 0:
                    status = "runtime_error"
                return {
                    "sandbox_available": True,
                    "status": status,
                    "status_description": status.replace("_", " ").title(),
                    "stdout": str(raw.get("stdout") or "").rstrip("\n"),
                    "stderr": stderr.strip(),
                    "compile_error": compile_err.strip(),
                    "time_ms": raw.get("time_ms"),
                    "memory_kb": raw.get("memory_kb"),
                }
            return {
                "sandbox_available": False,
                "status": "sandbox_http_error",
                "stdout": "",
                "stderr": f"Sandbox returned HTTP {resp.status_code}",
                "compile_error": "",
                "time_ms": None,
                "memory_kb": None,
            }
    except Exception as exc:
        logger.warning("Custom CODE_RUNNER_URL failed: %s", exc)
        return {
            "sandbox_available": False,
            "status": "sandbox_unreachable",
            "stdout": "",
            "stderr": f"Sandbox unreachable ({type(exc).__name__}).",
            "compile_error": "",
            "time_ms": None,
            "memory_kb": None,
        }


async def execute_single(language: str, source_code: str, stdin_data: str = "") -> Dict[str, Any]:
    """Run one sandboxed execution via custom runner (if set) or Judge0."""
    if (settings.CODE_RUNNER_URL or "").strip():
        return await _execute_via_custom_runner(language, source_code, stdin_data)
    return await _execute_via_judge0(language, source_code, stdin_data)


async def run_custom_code(
    problem: Dict[str, Any],
    language: str,
    source_code: str,
    custom_stdin: str = "",
) -> Dict[str, Any]:
    """Execute code with custom stdin input in the remote sandbox."""
    if language not in SUPPORTED_LANGUAGES:
        return {"sandbox_available": False, "status": "unsupported_language", "stderr": f"Unsupported language: {language}"}

    wrapped = build_execution_source(problem, language, source_code, custom_stdin, is_hidden_sql=False)
    res = await execute_single(language, wrapped, custom_stdin)
    return {
        "execution_mode": "remote_sandbox" if res.get("sandbox_available") else "sandbox_unavailable",
        "sandbox_provider": "judge0",
        "sandbox_configured": bool(res.get("sandbox_available")),
        "mode": "custom_input",
        **res,
    }


async def run_test_suite(
    problem: Dict[str, Any],
    language: str,
    source_code: str,
    include_hidden: bool = False,
) -> Dict[str, Any]:
    """
    Execute candidate solution against problem test cases in the remote sandbox.
    Never fabricates test passes if the sandbox is unreachable or compilation fails.
    """
    all_cases = list(problem.get("test_cases") or [])
    target_cases = all_cases if include_hidden else [c for c in all_cases if not c.get("hidden")]
    if not target_cases:
        target_cases = all_cases[:2]

    case_results: List[Dict[str, Any]] = []
    passed_count = 0
    total_time_ms = 0.0
    max_memory_kb = 0
    first_compile_error = ""
    first_stderr = ""
    first_stdout = ""
    sandbox_available = True
    overall_status = "accepted"

    for idx, tc in enumerate(target_cases):
        is_hidden = bool(tc.get("hidden"))
        tc_input = str(tc.get("input") or "")
        tc_expected = str(tc.get("expected") or "")
        wrapped = build_execution_source(
            problem,
            language,
            source_code,
            tc_input,
            is_hidden_sql=(language == "sql" and is_hidden),
        )

        res = await execute_single(language, wrapped, tc_input)
        if not res.get("sandbox_available"):
            sandbox_available = False
            overall_status = res.get("status", "sandbox_unreachable")
            first_stderr = res.get("stderr", "Sandbox unavailable.")
            case_results.append({
                "case_index": idx + 1,
                "hidden": is_hidden,
                "input": "[Hidden]" if is_hidden else tc_input,
                "expected": "[Hidden]" if is_hidden else tc_expected,
                "actual": "",
                "passed": False,
                "status": overall_status,
                "error": first_stderr,
                "time_ms": None,
                "memory_kb": None,
            })
            break

        if idx == 0:
            first_stdout = res.get("stdout", "")

        if res.get("time_ms") is not None:
            total_time_ms += float(res["time_ms"])
        if res.get("memory_kb") is not None:
            max_memory_kb = max(max_memory_kb, int(res["memory_kb"]))

        compile_err = res.get("compile_error", "")
        stderr = res.get("stderr", "")
        actual_out = res.get("stdout", "")

        if compile_err:
            first_compile_error = compile_err
            overall_status = "compilation_error"
            # Record compilation failure across all cases without re-compiling redundantly
            for rem_idx in range(idx, len(target_cases)):
                rem_tc = target_cases[rem_idx]
                rem_hidden = bool(rem_tc.get("hidden"))
                case_results.append({
                    "case_index": rem_idx + 1,
                    "hidden": rem_hidden,
                    "input": "[Hidden]" if rem_hidden else str(rem_tc.get("input") or ""),
                    "expected": "[Hidden]" if rem_hidden else str(rem_tc.get("expected") or ""),
                    "actual": "",
                    "passed": False,
                    "status": "compilation_error",
                    "error": compile_err,
                    "time_ms": res.get("time_ms"),
                    "memory_kb": res.get("memory_kb"),
                })
            break

        if stderr or res.get("status") in ("runtime_error", "time_limit_exceeded"):
            if not first_stderr:
                first_stderr = stderr or res.get("status_description", "Runtime Error")
            overall_status = res.get("status", "runtime_error")
            passed = False
        else:
            passed = normalize_output(actual_out) == normalize_output(tc_expected)
            if passed:
                passed_count += 1
            elif overall_status == "accepted":
                overall_status = "wrong_answer"

        case_results.append({
            "case_index": idx + 1,
            "hidden": is_hidden,
            "input": "[Hidden]" if is_hidden else tc_input,
            "expected": "[Hidden]" if is_hidden else tc_expected,
            "actual": "[Hidden]" if (is_hidden and not passed) else actual_out,
            "passed": passed,
            "status": "passed" if passed else (res.get("status") if stderr else "wrong_answer"),
            "error": stderr,
            "time_ms": res.get("time_ms"),
            "memory_kb": res.get("memory_kb"),
        })

    if sandbox_available and passed_count == len(target_cases) and len(target_cases) > 0:
        overall_status = "accepted"

    return {
        "sandbox_configured": sandbox_available,
        "sandbox_available": sandbox_available,
        "execution_mode": "remote_sandbox" if sandbox_available else "sandbox_unavailable",
        "sandbox_provider": "judge0",
        "status": overall_status,
        "stdout": first_stdout,
        "stderr": first_stderr,
        "compile_error": first_compile_error,
        "passed_cases": passed_count,
        "total_cases": len(target_cases),
        "execution_time_ms": round(total_time_ms, 2) if total_time_ms > 0 else None,
        "memory_used_kb": max_memory_kb if max_memory_kb > 0 else None,
        "test_results": case_results,
    }

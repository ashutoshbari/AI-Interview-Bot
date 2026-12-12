import os
import uuid
import json
import logging
import aiofiles
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, BackgroundTasks, Body, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db
from app.models.candidate import Candidate
from app.models.interview import Interview
from app.schemas.candidate import CandidateResponse
from app.schemas.otp import OTPSendRequest, OTPSendResponse, OTPVerifyRequest, OTPVerifyResponse, WarningRequest, WarningResponse
from app.services.resume_parser import extract_resume_with_metadata
from app.services.resume_extractor import analyze_job_description, extract_structured_resume
from app.models.platform import JobDescription, ResumeExtraction
from app.services.email_service import email_manager
from app.services.otp_service import otp_service
from app.config import settings

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/candidates", tags=["candidates"])

UPLOAD_DIR = Path(settings.UPLOAD_DIR)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_EXTENSIONS = {".pdf", ".doc", ".docx"}


@router.post("/register", response_model=CandidateResponse, status_code=201)
async def register_candidate(
    background_tasks: BackgroundTasks,
    name: str = Form(...),
    mobile: str = Form(...),
    email: str = Form(None),
    position: str = Form(default="Software Engineer"),
    experience_level: Optional[str] = Form(default=None),
    experience_years: Optional[float] = Form(default=None),
    job_description: Optional[str] = Form(default=None),
    resume: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Register a candidate with Indian or international mobile validation,
    multi-page/OCR resume extraction, optional JD analysis, and async AI structuring.
    """
    import re as _re
    logger.info("--- Registration Attempt Started ---")
    logger.info(f"Fields received: name='{name}', mobile='{mobile}', position='{position}'")

    try:
        # 1. Validate name
        name = name.strip()
        if len(name) < 2:
            raise HTTPException(status_code=400, detail="Name must be at least 2 characters long.")

        # 2. Validate mobile number (Indian 10-digit/+91 or E.164 international +7..15 digits)
        mobile_clean = mobile.strip().replace(" ", "").replace("-", "")
        if mobile_clean.startswith("+") and not mobile_clean.startswith("+91"):
            intl_digits = "".join(filter(str.isdigit, mobile_clean))
            if len(intl_digits) < 7 or len(intl_digits) > 15:
                raise HTTPException(
                    status_code=400,
                    detail="Please enter a valid international mobile number (7 to 15 digits with country code).",
                )
            normalized_mobile = f"+{intl_digits}"
        else:
            mobile_digits = _re.sub(r'^(\+91|91)', '', mobile_clean)
            mobile_digits = "".join(filter(str.isdigit, mobile_digits))
            if len(mobile_digits) != 10 or mobile_digits[0] not in "6789":
                logger.warning(f"Registration failed: Invalid Indian mobile ('{mobile}')")
                raise HTTPException(
                    status_code=400,
                    detail="Please enter a valid Indian mobile number (10 digits, starting with 6-9) or an international number with country code (+).",
                )
            normalized_mobile = f"+91{mobile_digits}"
        logger.info(f"Mobile normalized: {normalized_mobile}")

        # 3. Validate resume file
        if not resume or not resume.filename:
            raise HTTPException(status_code=400, detail="Resume file is required.")

        filename = resume.filename
        ext = Path(filename).suffix.lower()
        logger.info(f"File received: {filename} (extension: {ext})")

        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}'. Please upload PDF, DOC, or DOCX."
            )

        content = await resume.read()
        file_size_mb = len(content) / (1024 * 1024)

        if file_size_mb > settings.MAX_FILE_SIZE_MB:
            raise HTTPException(
                status_code=400,
                detail=f"File too large ({file_size_mb:.2f}MB). Max {settings.MAX_FILE_SIZE_MB}MB."
            )
        if len(content) == 0:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")

        # 4. Save file
        unique_filename = f"{uuid.uuid4().hex}{ext}"
        file_path = UPLOAD_DIR / unique_filename
        try:
            async with aiofiles.open(file_path, "wb") as f:
                await f.write(content)
            logger.info(f"File saved to: {file_path}")
        except Exception as e:
            logger.error(f"File save error: {e}", exc_info=True)
            raise HTTPException(status_code=500, detail="Server error: Could not save the uploaded file.")

        # 5. Extract text + metadata from all pages of resume
        try:
            from fastapi.concurrency import run_in_threadpool
            resume_text, parse_meta = await run_in_threadpool(extract_resume_with_metadata, str(file_path))
            logger.info(f"Text extracted: {len(resume_text)} chars via {parse_meta.get('extraction_method')}")
        except ValueError as e:
            file_path.unlink(missing_ok=True)
            raise HTTPException(status_code=422, detail=str(e))
        except Exception as e:
            logger.error(f"Text extraction error: {e}", exc_info=True)
            file_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail="Failed to process resume content.")

        # 6. Save candidate to DB immediately with cryptographic secure token
        import secrets as _secrets
        from datetime import datetime as _dt, timezone as _tz, timedelta as _td
        secure_token = _secrets.token_urlsafe(32)
        token_expires_at = _dt.now(_tz.utc) + _td(days=7)

        try:
            candidate = Candidate(
                name=name,
                mobile=normalized_mobile,
                email=email,
                position=position.strip() or "Software Engineer",
                experience_level=(experience_level or "").strip() or None,
                experience_years=experience_years,
                job_description_text=(job_description or "").strip() or None,
                resume_path=str(file_path),
                resume_text=resume_text,
                resume_summary=None,
                status="NOT_STARTED",
                secure_token=secure_token,
                token_expires_at=token_expires_at,
            )
            db.add(candidate)
            await db.commit()
            await db.refresh(candidate)
            logger.info(f"✅ DB Record Created: ID={candidate.id} Token={secure_token[:8]}... Name={candidate.name}")
        except Exception as e:
            logger.error(f"DB error during registration: {e}", exc_info=True)
            file_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail="Server error: Registration DB save failed.")

        # 7. Background: Deep structured resume extraction + optional JD analysis
        async def _process_resume_and_jd_bg(
            candidate_id: int,
            text: str,
            meta: dict,
            jd_txt: Optional[str],
            pos: str,
        ):
            try:
                from app.database import AsyncSessionLocal
                structured = await extract_structured_resume(text)
                summary_json = json.dumps(structured)
                conf = float((structured.get("confidence_scores") or {}).get("overall", 0.85))
                jd_analysis = None
                if jd_txt and len(jd_txt.strip()) >= 30:
                    jd_analysis = await analyze_job_description(jd_txt, structured, pos)

                async with AsyncSessionLocal() as bg_db:
                    bg_result = await bg_db.execute(select(Candidate).where(Candidate.id == candidate_id))
                    bg_cand = bg_result.scalar_one_or_none()
                    if bg_cand:
                        bg_cand.resume_summary = summary_json
                        bg_db.add(
                            ResumeExtraction(
                                candidate_id=candidate_id,
                                structured_json=summary_json,
                                confidence_score=conf,
                                page_count=int(meta.get("page_count", 1)),
                                extraction_method=str(meta.get("extraction_method", "hybrid")),
                                candidate_confirmed=False,
                            )
                        )
                        if jd_analysis is not None:
                            match_val = jd_analysis.get("match_score")
                            bg_cand.jd_match_score = float(match_val) if match_val is not None else None
                            bg_db.add(
                                JobDescription(
                                    candidate_id=candidate_id,
                                    job_title=jd_analysis.get("job_title") or pos,
                                    raw_text=jd_txt or "",
                                    extracted_json=json.dumps(jd_analysis),
                                    match_score=bg_cand.jd_match_score,
                                    matching_skills_json=json.dumps(jd_analysis.get("matching_skills") or []),
                                    missing_skills_json=json.dumps(jd_analysis.get("missing_skills") or []),
                                )
                            )
                        await bg_db.commit()
                        logger.info(f"[BG] ✅ Deep resume & JD extraction saved for candidate {candidate_id}")
            except Exception as exc:
                logger.error(f"[BG] Resume/JD extraction failed for {candidate_id}: {exc}")

        background_tasks.add_task(
            _process_resume_and_jd_bg,
            candidate.id,
            resume_text,
            parse_meta,
            job_description,
            candidate.position or "Software Engineer",
        )

        return candidate

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"CRITICAL REGISTRATION FAILURE: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error during registration.")
    finally:
        logger.info("--- Registration Attempt Ended ---")


@router.get("/{candidate_id}/status")
async def get_candidate_status(candidate_id: int, db: AsyncSession = Depends(get_db)):
    """Poll status to know when questions are ready."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
    return {"status": candidate.status, "name": candidate.name, "is_verified": getattr(candidate, "is_verified", False)}


async def _dispatch_candidate_otp(
    candidate: Candidate,
    db: AsyncSession,
    payload: Optional[OTPSendRequest] = None,
    email: Optional[str] = None,
    name: Optional[str] = None,
    mobile: Optional[str] = None,
) -> OTPSendResponse:
    """Sync optional contact overrides onto candidate and dispatch OTP."""
    target_email = ((payload.email if payload else None) or email or "").strip()
    target_name = ((payload.name if payload else None) or name or "").strip()
    target_mobile = ((payload.mobile if payload else None) or mobile or "").strip()

    updated = False
    if target_email and "@" in target_email and candidate.email != target_email:
        candidate.email = target_email
        updated = True
    if target_name and len(target_name) >= 2 and candidate.name != target_name:
        candidate.name = target_name
        updated = True
    if target_mobile and candidate.mobile != target_mobile:
        candidate.mobile = target_mobile
        updated = True
    if updated:
        await db.commit()
        await db.refresh(candidate)

    try:
        channels = await otp_service.create_and_send_otp(candidate, db)
        return OTPSendResponse(
            success=True,
            otp_sent=True,
            message=f"OTP sent via {', '.join(channels)}",
            channels=channels,
        )
    except ValueError as e:
        raise HTTPException(status_code=429, detail=str(e))
    except RuntimeError as e:
        logger.error(f"[OTP] Provider failure for candidate {candidate.id}: {e}")
        raise HTTPException(status_code=502, detail=str(e))
    except Exception as e:
        logger.error(f"Failed to send OTP for candidate {candidate.id}: {e}")
        raise HTTPException(status_code=500, detail="Unable to send the verification email right now.")


@router.post("/{candidate_id}/send-otp", response_model=OTPSendResponse)
async def send_otp(
    candidate_id: int,
    payload: Optional[OTPSendRequest] = Body(default=None),
    email: Optional[str] = Query(default=None),
    name: Optional[str] = Query(default=None),
    mobile: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Generate and send OTP via available channels (Email/SMS)."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    return await _dispatch_candidate_otp(candidate, db, payload=payload, email=email, name=name, mobile=mobile)


@router.post("/{candidate_id}/verify-otp", response_model=OTPVerifyResponse)
async def verify_otp(candidate_id: int, payload: OTPVerifyRequest, db: AsyncSession = Depends(get_db)):
    """Verify the submitted OTP code."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
        
    success, message = await otp_service.verify_otp(candidate_id, payload.otp_code, db)
    if not success:
        raise HTTPException(status_code=400, detail=message)
        
    return OTPVerifyResponse(verified=True, message=message)


@router.post("/{candidate_id}/record-warning", response_model=WarningResponse)
async def record_warning(candidate_id: int, payload: WarningRequest, db: AsyncSession = Depends(get_db)):
    """Record an anti-cheat warning (tab switch or copy-paste)."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")
        
    if payload.type == "tab_switch":
        candidate.tab_switch_count += 1
    elif payload.type == "copy_paste":
        candidate.copy_paste_count += 1
    else:
        raise HTTPException(status_code=400, detail="Invalid warning type")
        
    await db.commit()
    
    return WarningResponse(
        tab_switch_count=candidate.tab_switch_count,
        copy_paste_count=candidate.copy_paste_count
    )


# ── Secure Token Endpoints for Public Deep Links ──────────────────────────────

@router.get("/token/{token}")
async def get_candidate_by_token(token: str, db: AsyncSession = Depends(get_db)):
    """Resolve a secure public interview token, validating state and expiration."""
    from datetime import datetime as _dt, timezone as _tz

    result = await db.execute(select(Candidate).where(Candidate.secure_token == token))
    candidate = result.scalar_one_or_none()

    if not candidate:
        raise HTTPException(
            status_code=404,
            detail="This interview link is no longer valid or does not exist."
        )

    # Check expiration
    if candidate.token_expires_at:
        now = _dt.now(_tz.utc)
        exp = candidate.token_expires_at if candidate.token_expires_at.tzinfo else candidate.token_expires_at.replace(tzinfo=_tz.utc)
        if now > exp:
            raise HTTPException(
                status_code=410,
                detail="This interview link has expired. Please contact your hiring manager for a new link."
            )

    return {
        "valid": True,
        "candidate_id": candidate.id,
        "secure_token": candidate.secure_token,
        "name": candidate.name,
        "email": candidate.email,
        "mobile": candidate.mobile,
        "position": candidate.position,
        "status": candidate.status,
        "is_verified": candidate.is_verified,
        "current_stage": candidate.current_stage or "greeting",
        "is_completed": candidate.status == "COMPLETED",
        "created_at": candidate.created_at,
    }


@router.post("/token/{token}/send-otp", response_model=OTPSendResponse)
async def send_otp_by_token(
    token: str,
    payload: Optional[OTPSendRequest] = Body(default=None),
    email: Optional[str] = Query(default=None),
    name: Optional[str] = Query(default=None),
    mobile: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Generate and send OTP directly via the candidate's secure token."""
    result = await db.execute(select(Candidate).where(Candidate.secure_token == token))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Interview link not found")

    return await _dispatch_candidate_otp(candidate, db, payload=payload, email=email, name=name, mobile=mobile)


@router.post("/token/{token}/verify-otp")
async def verify_otp_by_token(
    token: str,
    payload: OTPVerifyRequest,
    db: AsyncSession = Depends(get_db)
):
    """Verify OTP directly via the candidate's secure token."""
    result = await db.execute(select(Candidate).where(Candidate.secure_token == token))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Interview link not found")

    success, message = await otp_service.verify_otp(candidate.id, payload.otp_code, db)
    if not success:
        raise HTTPException(status_code=400, detail=message)

    return {"verified": True, "message": message, "candidate_id": candidate.id}


@router.get("/{candidate_id}/profile")
async def get_candidate_profile(candidate_id: int, db: AsyncSession = Depends(get_db)):
    """Return extracted structured resume profile, metadata, and optional JD analysis."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    ext_res = await db.execute(
        select(ResumeExtraction)
        .where(ResumeExtraction.candidate_id == candidate_id)
        .order_by(ResumeExtraction.id.desc())
    )
    extraction = ext_res.scalars().first()

    jd_res = await db.execute(
        select(JobDescription)
        .where(JobDescription.candidate_id == candidate_id)
        .order_by(JobDescription.id.desc())
    )
    jd_row = jd_res.scalars().first()

    structured = {}
    if extraction and extraction.structured_json:
        structured = json.loads(extraction.structured_json)
    elif candidate.resume_summary:
        try:
            structured = json.loads(candidate.resume_summary)
        except Exception:
            structured = {}

    return {
        "candidate_id": candidate.id,
        "name": candidate.name,
        "email": candidate.email,
        "mobile": candidate.mobile,
        "position": candidate.position,
        "experience_level": candidate.experience_level,
        "experience_years": candidate.experience_years,
        "extraction_ready": bool(structured),
        "confidence_score": extraction.confidence_score if extraction else None,
        "page_count": extraction.page_count if extraction else 1,
        "extraction_method": extraction.extraction_method if extraction else "pending",
        "candidate_confirmed": extraction.candidate_confirmed if extraction else False,
        "structured_resume": structured,
        "job_description": json.loads(jd_row.extracted_json) if (jd_row and jd_row.extracted_json) else None,
        "jd_match_score": candidate.jd_match_score,
    }


@router.put("/{candidate_id}/profile")
async def confirm_candidate_profile(
    candidate_id: int,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
):
    """Allow candidate to review, edit, and confirm extracted resume info before starting."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    structured = payload.get("structured_resume")
    if isinstance(structured, dict):
        candidate.resume_summary = json.dumps(structured)
        ext_res = await db.execute(
            select(ResumeExtraction)
            .where(ResumeExtraction.candidate_id == candidate_id)
            .order_by(ResumeExtraction.id.desc())
        )
        extraction = ext_res.scalars().first()
        if extraction:
            extraction.structured_json = json.dumps(structured)
            extraction.candidate_confirmed = bool(payload.get("confirmed", True))
        else:
            db.add(
                ResumeExtraction(
                    candidate_id=candidate_id,
                    structured_json=json.dumps(structured),
                    candidate_confirmed=bool(payload.get("confirmed", True)),
                )
            )

    if payload.get("experience_level"):
        candidate.experience_level = str(payload["experience_level"]).strip()
    if payload.get("experience_years") is not None:
        candidate.experience_years = float(payload["experience_years"])

    await db.commit()
    return {"status": "confirmed", "candidate_id": candidate_id}


@router.post("/{candidate_id}/job-description")
async def analyze_candidate_jd(
    candidate_id: int,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
):
    """Analyze an optional Job Description against the candidate's extracted resume."""
    result = await db.execute(select(Candidate).where(Candidate.id == candidate_id))
    candidate = result.scalar_one_or_none()
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate not found")

    jd_text = str(payload.get("job_description") or "").strip()
    if len(jd_text) < 30:
        raise HTTPException(status_code=400, detail="Please paste a complete job description (at least 30 characters).")

    structured = {}
    if candidate.resume_summary:
        try:
            structured = json.loads(candidate.resume_summary)
        except Exception:
            structured = {}
    if not structured and candidate.resume_text:
        structured = await extract_structured_resume(candidate.resume_text)
        candidate.resume_summary = json.dumps(structured)

    jd_analysis = await analyze_job_description(
        jd_text=jd_text,
        structured_resume=structured,
        position=candidate.position or "Software Engineer",
    )
    match_score = jd_analysis.get("match_score")
    candidate.job_description_text = jd_text
    candidate.jd_match_score = float(match_score) if match_score is not None else None

    jd_record = JobDescription(
        candidate_id=candidate_id,
        job_title=jd_analysis.get("job_title") or candidate.position,
        raw_text=jd_text,
        extracted_json=json.dumps(jd_analysis),
        match_score=candidate.jd_match_score,
        matching_skills_json=json.dumps(jd_analysis.get("matching_skills") or []),
        missing_skills_json=json.dumps(jd_analysis.get("missing_skills") or []),
    )
    db.add(jd_record)
    await db.commit()

    return {
        "candidate_id": candidate_id,
        "jd_match_score": candidate.jd_match_score,
        "analysis": jd_analysis,
    }

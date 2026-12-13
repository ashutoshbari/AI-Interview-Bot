"""
Normalized relational models for ASHVANCE TECH – Smart Interview AI (Module 15).
Supports both PostgreSQL (production) and SQLite (local development) cleanly.
"""

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.sql import func

from app.database import Base


class JobPosition(Base):
    __tablename__ = "job_positions"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(120), unique=True, nullable=False, index=True)
    title = Column(String(180), nullable=False, index=True)
    category = Column(String(120), nullable=False, index=True)
    description = Column(Text, nullable=True)
    syllabus_json = Column(Text, nullable=True)
    evaluation_weights_json = Column(Text, nullable=True)
    is_coding_role = Column(Boolean, default=True, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class ResumeExtraction(Base):
    __tablename__ = "resume_extractions"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    structured_json = Column(Text, nullable=False)
    confidence_score = Column(Float, default=0.85)
    page_count = Column(Integer, default=1)
    extraction_method = Column(String(64), default="hybrid")
    candidate_confirmed = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class JobDescription(Base):
    __tablename__ = "job_descriptions"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    job_title = Column(String(180), nullable=True)
    raw_text = Column(Text, nullable=False)
    extracted_json = Column(Text, nullable=True)
    match_score = Column(Float, nullable=True)
    matching_skills_json = Column(Text, nullable=True)
    missing_skills_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class InterviewSession(Base):
    __tablename__ = "interview_sessions"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    position_slug = Column(String(120), nullable=True)
    current_stage = Column(String(64), default="introduction", nullable=False)
    stage_index = Column(Integer, default=1, nullable=False)
    total_questions = Column(Integer, default=12, nullable=False)
    duration_minutes = Column(Integer, default=20, nullable=False)
    mode = Column(String(32), default="video", nullable=False)
    status = Column(String(32), default="CREATED", nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class CodingSubmission(Base):
    __tablename__ = "coding_submissions"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("interview_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    interview_question_order = Column(Integer, nullable=True)
    problem_id = Column(String(80), nullable=True)
    problem_title = Column(String(200), nullable=False)
    problem_statement = Column(Text, nullable=True)
    language = Column(String(32), nullable=False)
    source_code = Column(Text, nullable=False)
    stdout = Column(Text, nullable=True)
    stderr = Column(Text, nullable=True)
    compile_error = Column(Text, nullable=True)
    test_results_json = Column(Text, nullable=True)
    passed_cases = Column(Integer, default=0)
    total_cases = Column(Integer, default=0)
    execution_time_ms = Column(Float, nullable=True)
    memory_used_kb = Column(Integer, nullable=True)
    time_complexity = Column(String(80), nullable=True)
    space_complexity = Column(String(80), nullable=True)
    score = Column(Float, nullable=True)
    ai_feedback = Column(Text, nullable=True)
    ai_evaluation_json = Column(Text, nullable=True)
    status = Column(String(32), default="IN_PROGRESS", nullable=False)
    locked = Column(Boolean, default=False, nullable=False)
    idempotency_key = Column(String(128), nullable=True, index=True)
    draft_updated_at = Column(DateTime(timezone=True), nullable=True)
    submitted_at = Column(DateTime(timezone=True), server_default=func.now())


class EvaluationResult(Base):
    __tablename__ = "evaluation_results"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    overall_score = Column(Float, nullable=False)
    performance_band = Column(String(64), nullable=False)
    category_scores_json = Column(Text, nullable=False)
    evidence_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class ProctoringEvent(Base):
    __tablename__ = "proctoring_events"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(64), nullable=False, index=True)
    severity = Column(String(24), default="warning", nullable=False)
    details = Column(Text, nullable=True)
    warning_number = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class ConsentRecord(Base):
    __tablename__ = "consent_records"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    camera_consented = Column(Boolean, default=False, nullable=False)
    mic_consented = Column(Boolean, default=False, nullable=False)
    recording_consented = Column(Boolean, default=False, nullable=False)
    disclosure_version = Column(String(32), default="v1.0", nullable=False)
    ip_address = Column(String(64), nullable=True)
    consented_at = Column(DateTime(timezone=True), server_default=func.now())


class RecordingMetadata(Base):
    __tablename__ = "recording_metadata"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="CASCADE"), nullable=False, index=True)
    storage_key = Column(String(512), nullable=False)
    mime_type = Column(String(80), default="video/webm")
    duration_seconds = Column(Integer, default=0)
    encryption_alg = Column(String(64), default="AES-256-GCM")
    retention_until = Column(DateTime(timezone=True), nullable=True)
    deletion_requested = Column(Boolean, default=False, nullable=False)
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class EmailNotification(Base):
    __tablename__ = "email_notifications"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id", ondelete="SET NULL"), nullable=True, index=True)
    recipient_email = Column(String(255), nullable=False, index=True)
    notification_type = Column(String(64), nullable=False)
    subject = Column(String(255), nullable=False)
    provider = Column(String(64), nullable=True)
    status = Column(String(32), nullable=False)
    detail = Column(Text, nullable=True)
    attempts = Column(Integer, default=1)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PrepProgress(Base):
    __tablename__ = "prep_progress"

    id = Column(Integer, primary_key=True, index=True)
    user_key = Column(String(128), nullable=False, index=True)
    position_slug = Column(String(120), nullable=False, index=True)
    topic_id = Column(String(120), nullable=False)
    completed = Column(Boolean, default=False, nullable=False)
    bookmarked = Column(Boolean, default=False, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    actor_email = Column(String(255), nullable=False, index=True)
    action = Column(String(120), nullable=False, index=True)
    target_type = Column(String(64), nullable=True)
    target_id = Column(String(64), nullable=True)
    metadata_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

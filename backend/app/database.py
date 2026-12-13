from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from app.config import settings

# Engine configuration
engine_kwargs = {
    "echo": False,
}

if "sqlite" not in settings.DATABASE_URL:
    engine_kwargs.update({
        "pool_pre_ping": True,
        "pool_size": 10,
        "max_overflow": 20,
    })

engine = create_async_engine(settings.DATABASE_URL, **engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with AsyncSessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def create_tables():
    """Create all tables on startup and apply safe additive column migrations."""
    async with engine.begin() as conn:
        from app.models import candidate, interview  # noqa: F401
        from app.models import otp_verification      # noqa: F401
        from app.models import platform              # noqa: F401
        await conn.run_sync(Base.metadata.create_all)

        migrations = [
            ("otp_verifications", "attempt_count", "INTEGER NOT NULL DEFAULT 0"),
            ("candidates", "secure_token", "VARCHAR(64)"),
            ("candidates", "token_expires_at", "DATETIME"),
            ("candidates", "completion_email_sent", "BOOLEAN NOT NULL DEFAULT 0"),
            ("candidates", "completion_email_sent_at", "DATETIME"),
            ("candidates", "experience_level", "VARCHAR(64)"),
            ("candidates", "experience_years", "FLOAT"),
            ("candidates", "job_description_text", "TEXT"),
            ("candidates", "jd_match_score", "FLOAT"),
            ("candidates", "deletion_requested", "BOOLEAN NOT NULL DEFAULT 0"),
            ("coding_submissions", "interview_question_order", "INTEGER"),
            ("coding_submissions", "problem_statement", "TEXT"),
            ("coding_submissions", "compile_error", "TEXT"),
            ("coding_submissions", "test_results_json", "TEXT"),
            ("coding_submissions", "execution_time_ms", "FLOAT"),
            ("coding_submissions", "memory_used_kb", "INTEGER"),
            ("coding_submissions", "ai_evaluation_json", "TEXT"),
            ("coding_submissions", "status", "VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'"),
            ("coding_submissions", "locked", "BOOLEAN NOT NULL DEFAULT 0"),
            ("coding_submissions", "idempotency_key", "VARCHAR(128)"),
            ("coding_submissions", "draft_updated_at", "DATETIME"),
        ]

        if "sqlite" in settings.DATABASE_URL:
            existing_cols: dict[str, set[str]] = {}
            for table, col, col_def in migrations:
                if table not in existing_cols:
                    res = await conn.exec_driver_sql(f"PRAGMA table_info({table})")
                    existing_cols[table] = {row[1] for row in res.fetchall()}
                if col not in existing_cols[table]:
                    await conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}")
            await conn.exec_driver_sql(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_candidates_secure_token ON candidates (secure_token)"
            )
        else:
            for table, col, col_def in migrations:
                pg_def = col_def.replace("DATETIME", "TIMESTAMPTZ").replace("DEFAULT 0", "DEFAULT FALSE") if "BOOLEAN" in col_def else col_def.replace("DATETIME", "TIMESTAMPTZ")
                await conn.exec_driver_sql(
                    f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {pg_def}"
                )

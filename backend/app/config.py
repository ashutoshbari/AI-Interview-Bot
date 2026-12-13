from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    PROJECT_NAME: str = "AI Interview Bot"
    VERSION: str = "1.0.0"

    # Database
    DATABASE_URL: str = "sqlite+aiosqlite:///./ai_interview.db"

    # OpenAI (legacy)
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    # Google Gemini
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"

    # Ollama (Local AI)
    OLLAMA_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3"

    # File Storage
    UPLOAD_DIR: str = "uploads"
    MAX_FILE_SIZE_MB: int = 10

    # Interview settings
    QUESTIONS_PER_INTERVIEW: int = 12

    # Frontend URL (for CORS)
    NEXT_PUBLIC_API_URL: str = "http://localhost:3000"

    # ── Email (SMTP & HTTP Providers) ─────────────────────────────────────────
    # Interviewer/HR/Admin email — receives alerts when candidates complete interviews
    INTERVIEWER_EMAIL: str = "ashutoshbariofficial@gmail.com"
    ADMIN_EMAIL: str = "ashutoshbariofficial@gmail.com"
    ADMIN_PASSWORD_HASH: str = ""
    ADMIN_PASSWORD: str = ""
    JWT_SECRET: str = ""
    JWT_EXPIRY_HOURS: int = 12

    # ── Sandboxed Code Execution & Private Storage ────────────────────────────
    ENABLE_CODING_INTERVIEW: bool = True
    CODE_RUNNER_URL: str = ""
    CODE_RUNNER_API_KEY: str = ""
    JUDGE0_API_URL: str = "https://ce.judge0.com"
    JUDGE0_API_KEY: str = ""
    JUDGE0_API_HOST: str = ""
    CODE_EXECUTION_TIMEOUT_SEC: float = 8.0
    CODE_MEMORY_LIMIT_KB: int = 262144
    CODE_RATE_LIMIT_PER_MIN: int = 25
    S3_BUCKET: str = ""
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    RECORDING_ENCRYPTION_KEY: str = ""

    # Candidate email sender settings (Gmail SMTP)
    MAIL_USERNAME: str = ""
    MAIL_PASSWORD: str = ""          # Use a Gmail App Password (not your real password)
    MAIL_FROM: str = "ai.interview.bot@gmail.com"
    MAIL_PORT: int = 587
    MAIL_SERVER: str = "smtp.gmail.com"
    MAIL_STARTTLS: bool = True
    MAIL_SSL_TLS: bool = False
    USE_CREDENTIALS: bool = True
    VALIDATE_CERTS: bool = True

    # Optional HTTPS Email APIs (for platforms like Render Free Tier that block SMTP ports)
    RESEND_API_KEY: str = ""
    BREVO_API_KEY: str = ""
    EMAIL_RELAY_URL: str = ""
    EMAIL_RELAY_SECRET: str = ""
    FRONTEND_URL: str = "https://frontend-nine-tau-65.vercel.app"

    # ── OTP Settings ──────────────────────────────────────────────────────────
    OTP_EXPIRY_MINUTES: int = 10
    OTP_RESEND_COOLDOWN_SECONDS: int = 60

    # ── Twilio (optional — SMS OTP) ───────────────────────────────────────────
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM_NUMBER: str = ""

    # ── TTS (Text-to-Speech) ───────────────────────────────────────────────────
    TTS_LANGUAGE: str = "en"
    TTS_TLD: str = "co.in"       # Indian English fallback gTTS accent
    TTS_SLOW: bool = False
    TTS_VOICE: str = "en-IN-NeerjaExpressiveNeural"  # Natural Indian English female neural voice
    TTS_RATE: str = "-2%"                            # Crisp, natural conversational interview pace

    # ── LiveAvatar / Simli WebRTC & Deepgram STT ──────────────────────────────
    LIVEAVATAR_API_KEY: str = ""
    LIVEAVATAR_AVATAR_ID: str = ""
    LIVEAVATAR_VOICE_ID: str = ""
    LIVEAVATAR_CONTEXT_ID: str = ""
    LIVEAVATAR_API_URL: str = "https://api.liveavatar.com"
    LIVEAVATAR_MODE: str = "FULL"
    SIMLI_API_KEY: str = ""
    SIMLI_FACE_ID: str = "a6d08e06-038a-4b32-84ae-b02e0f0f1140"
    SIMLI_BACKGROUND_ID: str = "064d4cf0-f1d5-42c2-a885-6643bc10222d"
    SIMLI_API_URL: str = "https://api.simli.ai"
    DEEPGRAM_API_KEY: str = ""

    # ── WebSocket ──────────────────────────────────────────────────────────────
    WS_HEARTBEAT_INTERVAL: int = 30  # seconds

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"


def get_settings() -> Settings:
    return Settings()


settings = get_settings()

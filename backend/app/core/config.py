"""Application settings. Everything comes from the environment (or backend/.env in development)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(ENV_FILE), env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    secret_key: str
    database_url: str
    migration_database_url: str | None = None

    app_base_url: str = "http://localhost:3000"
    allowed_origins: str = ""

    # cookies / sessions
    cookie_secure: bool = False
    cookie_domain: str = ""
    session_idle_minutes: int = 12 * 60
    session_absolute_hours: int = 24
    session_remember_days: int = 14
    admin_session_idle_minutes: int = 60
    admin_session_absolute_hours: int = 12
    admin_require_2fa: bool = False

    # abuse protection
    login_max_failures: int = 5
    login_lockout_minutes: int = 15
    register_max_per_ip_hour: int = 10
    verify_max_attempts: int = 5
    resend_cooldown_seconds: int = 60

    # email
    email_backend: str = "console"  # console | smtp
    email_from: str = "eGhai Books <no-reply@books.eghai.in>"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_starttls: bool = True

    enable_api_docs: bool = False
    sentry_dsn: str = ""

    # Phase 2 (declared now so configuration is documented in one place)
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def is_development(self) -> bool:
        return self.app_env == "development"

    @property
    def origins(self) -> set[str]:
        out = {self.app_base_url.rstrip("/")}
        out.update(o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip())
        if self.is_development:
            out.update({"http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:8000"})
        return out

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.is_production:
            problems = []
            if len(self.secret_key) < 32 or self.secret_key.lower().startswith("change-me"):
                problems.append("SECRET_KEY must be a random value of at least 32 characters")
            if not self.cookie_secure:
                problems.append("COOKIE_SECURE must be true in production")
            if not self.app_base_url.startswith("https://"):
                problems.append("APP_BASE_URL must be https in production")
            if self.email_backend == "console":
                problems.append("EMAIL_BACKEND must not be 'console' in production")
            if problems:
                raise ValueError("Unsafe production configuration: " + "; ".join(problems))
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]


settings = get_settings()

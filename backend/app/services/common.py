"""Small shared types for services."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timezone


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class RequestMeta:
    ip: str | None = None
    user_agent: str | None = None
    request_id: str | None = None


@dataclass(frozen=True)
class Actor:
    """Who is performing an action. Passed explicitly so audit and RLS context are never implicit."""

    type: str  # user | admin | system | anonymous
    id: uuid.UUID | None = None
    label: str | None = None  # email snapshot for readable audit trails


SYSTEM = Actor("system", None, "system")
ANONYMOUS = Actor("anonymous", None, None)


def today_for(company) -> "date":
    """Today's date in the BUSINESS's time zone (not the server's), so 'is this date in the future / overdue / a finished year' is
    answered the way the user sees their calendar. Falls back to Asia/Kolkata."""
    from datetime import date, datetime
    from zoneinfo import ZoneInfo
    try:
        return datetime.now(ZoneInfo(getattr(company, "timezone", None) or "Asia/Kolkata")).date()
    except Exception:
        return datetime.now(ZoneInfo("Asia/Kolkata")).date()

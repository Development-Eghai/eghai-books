"""Database-backed abuse protection (accurate across multiple API workers; no extra infrastructure).

Events are recorded in autonomous transactions so a failed request still counts. Emails are never stored raw:
`subject_key` is a SHA-256 of the lower-cased identifier.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.db import session_scope
from app.core.errors import RateLimited
from app.core.security import sha256_hex
from app.models.identity import AuthEvent
from app.services.common import utcnow


def subject_key(identifier: str) -> str:
    return sha256_hex(identifier.strip().lower())


def record(event_type: str, *, subject: str | None = None, ip: str | None = None, success: bool = False) -> None:
    with session_scope() as s:
        s.add(AuthEvent(event_type=event_type, subject_key=subject_key(subject) if subject else None, ip=ip, success=success))


def last_success(db: Session, event_type: str, *, subject: str) -> datetime | None:
    return db.execute(
        select(func.max(AuthEvent.created_at)).where(
            AuthEvent.event_type == event_type, AuthEvent.subject_key == subject_key(subject), AuthEvent.success.is_(True)
        )
    ).scalar_one_or_none()


def count_recent(
    db: Session, event_type: str, *, window: timedelta, subject: str | None = None, ip: str | None = None,
    success: bool | None = None, after: datetime | None = None,
) -> int:
    since = utcnow() - window
    if after is not None and after > since:
        since = after
    q = select(func.count()).select_from(AuthEvent).where(
        AuthEvent.event_type == event_type, AuthEvent.created_at > since
    )
    if subject is not None:
        q = q.where(AuthEvent.subject_key == subject_key(subject))
    if ip is not None:
        q = q.where(AuthEvent.ip == ip)
    if success is not None:
        q = q.where(AuthEvent.success == success)
    return int(db.execute(q).scalar_one())


def enforce(
    db: Session, event_type: str, *, limit: int, window: timedelta, subject: str | None = None, ip: str | None = None,
    success: bool | None = None, message: str | None = None,
) -> None:
    """Raise RateLimited if `limit` events of this type already happened inside `window`."""
    if count_recent(db, event_type, window=window, subject=subject, ip=ip, success=success) >= limit:
        raise RateLimited(
            message,
            headers={"Retry-After": str(int(window.total_seconds()))},
        )


def purge_old(db: Session, older_than_days: int = 30) -> int:
    # API calls are only needed for the per-minute limit, so they are kept for a day, not a month
    db.execute(delete(AuthEvent).where(AuthEvent.event_type == "api_request", AuthEvent.created_at < utcnow() - timedelta(days=1)))
    res = db.execute(delete(AuthEvent).where(AuthEvent.created_at < utcnow() - timedelta(days=older_than_days)))
    return res.rowcount or 0

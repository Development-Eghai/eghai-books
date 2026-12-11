"""Development-only helpers. This router is mounted ONLY when APP_ENV=development (see app/main.py)."""
from __future__ import annotations

from fastapi import APIRouter, Query
from sqlalchemy import select

from app.api.deps import DbSession
from app.models.ops import EmailOutbox

router = APIRouter(prefix="/dev", tags=["dev-only"])


@router.get("/outbox")
def outbox(db: DbSession, to: str | None = Query(None), limit: int = Query(20, ge=1, le=100)) -> dict:
    """Read recent outgoing emails (verification codes/links) without an SMTP server."""
    q = select(EmailOutbox).order_by(EmailOutbox.created_at.desc()).limit(limit)
    if to:
        q = q.where(EmailOutbox.to_email == to.strip().lower())
    rows = db.execute(q).scalars().all()
    return {"items": [{"id": str(r.id), "to": r.to_email, "template": r.template_key, "subject": r.subject, "status": r.status,
                       "body": r.body_text, "created_at": r.created_at.isoformat()} for r in rows]}

"""Periodic maintenance jobs. Each job is idempotent and safe to run concurrently / repeatedly.

Licence state is DERIVED from dates at request time (see licensing.derive_state), so these jobs do not decide who has
access; they persist the transitions (so reports and the admin directory show them) and clean up old data.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from sqlalchemy import delete, select

from app.core import ratelimit
from app.core.db import system_scope
from app.domain import enums
from app.models.identity import AdminSession, EmailVerification, PasswordResetToken, UserSession
from app.models.ops import EmailOutbox
from app.models.subscriptions import License, Subscription
from app.services import audit, subscriptions
from app.services.common import SYSTEM, utcnow

log = logging.getLogger("eghai.jobs")
_LIVE = ("trial", "active", "free_approved", "grace_period", "cancelled")


def persist_expiry_transitions(now: datetime | None = None) -> dict:
    """trial/active/free -> grace_period -> expired. Lifetime (expires_at IS NULL) is never touched."""
    now = now or utcnow()
    moved = {"grace": 0, "expired": 0}
    with system_scope() as db:
        subs = db.execute(
            select(Subscription).where(Subscription.is_current.is_(True), Subscription.status.in_(_LIVE),
                                       Subscription.expires_at.is_not(None), Subscription.expires_at < now)
        ).scalars().all()
        for sub in subs:
            lic = db.execute(select(License).where(License.subscription_id == sub.id).order_by(License.created_at.desc()).limit(1)).scalar_one_or_none()
            if lic is not None and lic.type == "lifetime":
                continue  # defence in depth: a lifetime licence must never expire
            grace_end = sub.expires_at + timedelta(days=sub.grace_days if sub.status != "cancelled" else 0)
            old = sub.status
            if now > grace_end:
                if old == "expired":
                    continue
                sub.status = "expired"
                if lic is not None and lic.status == "active":
                    lic.status = "expired"
                subscriptions.event(db, sub.tenant_id, sub, enums.EVT_EXPIRED, actor=SYSTEM, from_status=old, to_status="expired",
                                    payload={"expired_at": sub.expires_at.isoformat()})
                audit.append(db, actor=SYSTEM, action="subscription.expired", tenant_id=sub.tenant_id, entity_type="subscription",
                             entity_id=sub.id, summary={"from": old, "expires_at": sub.expires_at.isoformat()})
                moved["expired"] += 1
            elif old != "grace_period":
                sub.status = "grace_period"
                subscriptions.event(db, sub.tenant_id, sub, enums.EVT_GRACE, actor=SYSTEM, from_status=old, to_status="grace_period",
                                    payload={"grace_ends_at": grace_end.isoformat()})
                audit.append(db, actor=SYSTEM, action="subscription.grace_started", tenant_id=sub.tenant_id, entity_type="subscription",
                             entity_id=sub.id, summary={"from": old, "grace_ends_at": grace_end.isoformat()})
                moved["grace"] += 1
    return moved


def purge_expired_data(now: datetime | None = None) -> dict:
    now = now or utcnow()
    with system_scope() as db:
        s1 = db.execute(delete(UserSession).where(UserSession.absolute_expires_at < now - timedelta(days=30))).rowcount
        s2 = db.execute(delete(AdminSession).where(AdminSession.absolute_expires_at < now - timedelta(days=30))).rowcount
        t1 = db.execute(delete(EmailVerification).where(EmailVerification.expires_at < now - timedelta(days=7))).rowcount
        t2 = db.execute(delete(PasswordResetToken).where(PasswordResetToken.expires_at < now - timedelta(days=7))).rowcount
        # sent emails may contain one-time codes/links: drop the bodies after a week
        db.execute(EmailOutbox.__table__.update().where(EmailOutbox.status == "sent", EmailOutbox.sent_at < now - timedelta(days=7),
                                                         EmailOutbox.body_text != "").values(body_text="", body_html=None))
        ev = ratelimit.purge_old(db, 30)
        from app.services import recycle_bin
        rb = recycle_bin.purge_all_expired(db)      # deleted records past their 30 days in the Recycle Bin
    return {"sessions": (s1 or 0) + (s2 or 0), "tokens": (t1 or 0) + (t2 or 0), "auth_events": ev, "recycle_bin": rb}


def run_all() -> dict:
    from app.services.email import deliver_pending

    result = {"expiry": persist_expiry_transitions(), "purged": purge_expired_data(), "emails_sent": deliver_pending()}
    log.info("jobs_ran", extra=result)
    return result

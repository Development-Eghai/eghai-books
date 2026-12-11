"""Email: configurable templates -> outbox (durable) -> pluggable delivery backend (console | smtp).

Templates have built-in defaults and can be overridden per key from the `email_templates` table (admin-editable
wording, Phase 2 UI). Placeholders are written {{ name }}; values are HTML-escaped in the HTML body.
"""
from __future__ import annotations

import html
import logging
import re
import smtplib
import uuid
from email.message import EmailMessage

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import session_scope
from app.models.ops import EmailOutbox, EmailTemplate
from app.services.common import utcnow

log = logging.getLogger("eghai.email")

_PLACEHOLDER = re.compile(r"{{\s*(\w+)\s*}}")

# key -> (subject, text body). The HTML body is generated from the text body by `_to_html`.
DEFAULT_TEMPLATES: dict[str, tuple[str, str]] = {
    "verify_email": (
        "Verify your email for eGhai Books",
        "Hello {{ name }},\n\nWelcome to eGhai Books. Please verify your email address to continue setting up your "
        "business.\n\nYour verification code: {{ otp }}\n\nOr open this link:\n{{ link }}\n\n"
        "The code and link expire in {{ hours }} hours. If you did not create this account you can ignore this email.\n\n"
        "- eGhai Books",
    ),
    "welcome_trial": (
        "Your eGhai Books workspace is ready",
        "Hello {{ name }},\n\nYour workspace for {{ company }} is ready. Your plan: {{ plan }} ({{ validity }}).\n\n"
        "Sign in to continue: {{ link }}\n\n- eGhai Books",
    ),
    "password_reset": (
        "Reset your eGhai Books password",
        "Hello {{ name }},\n\nWe received a request to reset your password. Use the link below within {{ minutes }} minutes:\n"
        "{{ link }}\n\nIf you did not ask for this, you can safely ignore this email - your password will not change.\n\n"
        "- eGhai Books",
    ),
    "password_changed": (
        "Your eGhai Books password was changed",
        "Hello {{ name }},\n\nYour password was just changed and all other sessions were signed out. If this was not "
        "you, reset your password immediately: {{ link }}\n\n- eGhai Books",
    ),
    "user_invitation": (
        "{{ inviter }} invited you to {{ company }} on eGhai Books",
        "Hello,\n\n{{ inviter }} has invited you to join {{ company }} on eGhai Books as {{ role }}.\n\nAccept the invitation: "
        "{{ link }}\n\nThis invitation expires in {{ days }} days.\n\n- eGhai Books",
    ),
    "access_granted": (
        "Your eGhai Books access has been activated",
        "Hello {{ name }},\n\nYour eGhai Books account for {{ company }} has been activated on the {{ plan }} plan "
        "({{ validity }}). No payment is required.\n\nSign in: {{ link }}\n\n- eGhai Books",
    ),
    "account_approved": (
        "Your eGhai Books account is approved",
        "Hello {{ name }},\n\nGood news - your account for {{ company }} has been approved. Sign in: {{ link }}\n\n- eGhai Books",
    ),
    "account_rejected": (
        "Update on your eGhai Books registration",
        "Hello {{ name }},\n\nWe could not approve the registration for {{ company }} at this time. {{ reason }}\n"
        "Please contact support if you believe this is a mistake.\n\n- eGhai Books",
    ),
    "account_suspended": (
        "Your eGhai Books account has been suspended",
        "Hello {{ name }},\n\nThe account for {{ company }} has been suspended. {{ reason }}\nPlease contact support to resolve this. "
        "Your data is safe and has not been deleted.\n\n- eGhai Books",
    ),
    "account_reactivated": (
        "Your eGhai Books account is active again",
        "Hello {{ name }},\n\nThe account for {{ company }} has been reactivated. Sign in: {{ link }}\n\n- eGhai Books",
    ),
    "admin_message": (
        "{{ subject }}",
        "Hello {{ name }},\n\n{{ message }}\n\n- eGhai Books support",
    ),
    "admin_invite": (
        "You have been added to the eGhai Books admin team",
        "Hello {{ name }},\n\nYou have been added to the eGhai Books admin console as {{ role }}. Set your password within "
        "{{ minutes }} minutes using this link:\n{{ link }}\n\nYou will be asked to set up two-factor authentication.\n\n- eGhai Books",
    ),
    "admin_password_reset": (
        "Reset your eGhai Books admin password",
        "Hello {{ name }},\n\nUse this link within {{ minutes }} minutes to set a new admin password:\n{{ link }}\n\n- eGhai Books",
    ),
}


def _render(template: str, variables: dict, *, escape: bool) -> str:
    def sub(m: re.Match) -> str:
        v = str(variables.get(m.group(1), ""))
        return html.escape(v) if escape else v

    return _PLACEHOLDER.sub(sub, template)


def _to_html(text_body: str) -> str:
    safe = html.escape(text_body)
    safe = re.sub(r"(https?://[^\s<]+)", r'<a href="\1">\1</a>', safe)
    paras = "".join(f"<p style='margin:0 0 12px'>{p.replace(chr(10), '<br>')}</p>" for p in safe.split("\n\n"))
    return (
        "<div style=\"font-family:Inter,Arial,sans-serif;color:#1f2933;max-width:560px;margin:auto\">"
        "<div style='border-bottom:3px solid #2e7d46;padding:12px 0;margin-bottom:16px;font-weight:700;color:#1d5c32'>"
        "eGhai Books</div>" + paras + "</div>"
    )


def render_template(db: Session, key: str, variables: dict) -> tuple[str, str, str]:
    override = db.get(EmailTemplate, key)
    subject_t, body_t = (override.subject, override.body_text) if override else DEFAULT_TEMPLATES[key]
    subject = " ".join(_render(subject_t, variables, escape=False).split())  # one line: no header injection via names/subjects
    body_text = _render(body_t, variables, escape=False)
    body_html = override.body_html if override and override.body_html else None
    body_html = _render(body_html, variables, escape=True) if body_html else _to_html(body_text)
    return subject, body_text, body_html


def queue_email(
    db: Session, *, to: str, template_key: str, variables: dict, tenant_id: uuid.UUID | None = None
) -> EmailOutbox:
    """Persist an email in the outbox inside the caller's transaction. Delivery happens after commit."""
    subject, body_text, body_html = render_template(db, template_key, variables)
    row = EmailOutbox(
        to_email=to, template_key=template_key, subject=subject, body_text=body_text, body_html=body_html,
        tenant_id=tenant_id, status="queued",
    )
    db.add(row)
    db.flush()
    return row


def _deliver_console(row: EmailOutbox) -> None:
    log.info("email_console", extra={"to": row.to_email, "subject": row.subject, "template": row.template_key})


def _deliver_smtp(row: EmailOutbox) -> None:
    msg = EmailMessage()
    msg["From"] = settings.email_from
    msg["To"] = row.to_email
    msg["Subject"] = row.subject
    msg.set_content(row.body_text)
    if row.body_html:
        msg.add_alternative(row.body_html, subtype="html")
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as smtp:
        if settings.smtp_starttls:
            smtp.starttls()
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        smtp.send_message(msg)


def deliver_pending(limit: int = 50) -> int:
    """Send queued emails (called after a request via BackgroundTasks and by the worker). Idempotent, safe to repeat."""
    sent = 0
    with session_scope(platform=True) as db:
        rows = db.execute(
            select(EmailOutbox).where(EmailOutbox.status == "queued", EmailOutbox.attempts < 5)
            .order_by(EmailOutbox.created_at).limit(limit).with_for_update(skip_locked=True)
        ).scalars().all()
        for row in rows:
            row.attempts += 1
            try:
                (_deliver_smtp if settings.email_backend == "smtp" else _deliver_console)(row)
                row.status, row.sent_at, row.last_error = "sent", utcnow(), None
                sent += 1
            except Exception as exc:  # never let one bad address block the queue
                row.last_error = str(exc)[:500]
                if row.attempts >= 5:
                    row.status = "failed"
                log.warning("email_delivery_failed", extra={"template": row.template_key, "error": row.last_error})
    return sent

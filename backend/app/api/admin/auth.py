"""eGhai Books Admin authentication - a separate identity store, cookie and permission system from the client app."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from pydantic import BaseModel, Field

from app.api.deps import (
    AdminAuth, DbSession, Meta, admin_ctx, clear_session_cookies, set_session_cookies,
)
from app.core.config import settings
from app.domain.permissions import ADMIN_ROLES, admin_permissions
from app.models.identity import AdminUser
from app.services import audit, auth as auth_svc
from app.services.common import Actor
from app.services.email import deliver_pending

router = APIRouter(prefix="/admin/auth", tags=["admin-auth"])


class AdminLoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=200)
    totp_code: str | None = Field(default=None, max_length=12)


class CodeIn(BaseModel):
    code: str = Field(max_length=12)


class EmailIn(BaseModel):
    email: str = Field(max_length=320)


class ResetIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


def admin_dict(a: AdminUser) -> dict:
    return {
        "id": str(a.id), "email": a.email, "full_name": a.full_name, "role": a.role, "role_label": ADMIN_ROLES[a.role]["label"],
        "permissions": admin_permissions(a.role), "totp_enabled": a.totp_enabled,
        "requires_2fa_enrolment": auth_svc.admin_requires_2fa_enrolment(a),
        "last_login_at": a.last_login_at.isoformat() if a.last_login_at else None,
    }


@router.post("/login")
def login(body: AdminLoginIn, response: Response, db: DbSession, meta: Meta) -> dict:
    admin, issued = auth_svc.admin_login(db, email=body.email, password=body.password, totp_code=body.totp_code, meta=meta)
    set_session_cookies(response, issued, admin=True)
    return {"admin": admin_dict(admin)}


@router.post("/logout")
def logout(auth: Annotated[AdminAuth, Depends(admin_ctx(allow_unenrolled=True))], response: Response, db: DbSession, meta: Meta) -> dict:
    from app.services.common import utcnow
    auth.session.revoked_at = utcnow()
    audit.append(db, actor=Actor("admin", auth.admin.id, auth.admin.email), action="admin.logout", entity_type="admin_user",
                 entity_id=auth.admin.id, meta=meta)
    clear_session_cookies(response, admin=True)
    return {"signed_out": True}


@router.get("/me")
def me(auth: Annotated[AdminAuth, Depends(admin_ctx(allow_unenrolled=True))]) -> dict:
    return {"admin": admin_dict(auth.admin)}


@router.post("/2fa/setup")
def totp_setup(auth: Annotated[AdminAuth, Depends(admin_ctx(allow_unenrolled=True))]) -> dict:
    secret, uri = auth_svc.totp_begin(auth.admin)
    return {"secret": secret, "otpauth_uri": uri}


@router.post("/2fa/enable")
def totp_enable(body: CodeIn, auth: Annotated[AdminAuth, Depends(admin_ctx(allow_unenrolled=True))], db: DbSession, meta: Meta) -> dict:
    auth_svc.totp_enable(auth.admin, body.code)
    audit.append(db, actor=Actor("admin", auth.admin.id, auth.admin.email), action="admin.2fa_enabled", entity_type="admin_user",
                 entity_id=auth.admin.id, meta=meta)
    return {"enabled": True}


@router.post("/forgot-password", status_code=202)
def forgot(body: EmailIn, db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    """Generic response whether or not the address belongs to an admin (no enumeration)."""
    from datetime import timedelta
    from sqlalchemy import func, select
    from app.core import ratelimit

    email_n = body.email.strip().lower()
    ratelimit.enforce(db, "admin_forgot", limit=5, window=timedelta(hours=1), subject=email_n)
    ratelimit.record("admin_forgot", subject=email_n, ip=meta.ip)
    admin = db.execute(select(AdminUser).where(func.lower(AdminUser.email) == email_n)).scalar_one_or_none()
    if admin is not None and admin.status == "active":
        auth_svc._issue_reset(db, "admin", admin.id, admin.email, admin.full_name, "admin_password_reset", meta)
        bg.add_task(deliver_pending)
    return {"message": "If this address belongs to an admin account, a reset link has been sent."}


@router.post("/reset-password")
def reset(body: ResetIn, db: DbSession, meta: Meta) -> dict:
    auth_svc.reset_password(db, body.token, body.password, meta, admin=True)
    return {"reset": True}

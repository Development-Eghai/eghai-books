"""Client authentication endpoints (register, verify, login, logout, me, password, 2FA)."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel, Field

from app.api.deps import (
    SESSION_COOKIE, ClientAuth, DbSession, Meta, clear_session_cookies, require_user, set_session_cookies,
)
from app.core.config import settings
from app.core.db import set_context
from app.core.errors import ValidationFailed
from app.models.identity import User
from app.services import auth as auth_svc
from app.services import onboarding
from app.services.email import deliver_pending
from app.services.workspace import workspace_summary

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    email: str = Field(max_length=320)
    mobile: str | None = Field(default=None, max_length=32)
    password: str = Field(max_length=200)
    confirm_password: str = Field(max_length=200)
    country: str = Field(default="IN", min_length=2, max_length=2)
    accept_terms: bool = False


class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=200)
    remember: bool = False
    totp_code: str | None = Field(default=None, max_length=12)


class VerifyIn(BaseModel):
    token: str | None = Field(default=None, max_length=200)
    otp: str | None = Field(default=None, max_length=10)


class EmailIn(BaseModel):
    email: str = Field(max_length=320)


class ResetIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(max_length=200)


class CodeIn(BaseModel):
    code: str = Field(max_length=12)


class PasswordIn(BaseModel):
    password: str = Field(max_length=200)


def _user_dict(u: User) -> dict:
    return {
        "id": str(u.id), "email": u.email, "full_name": u.full_name, "mobile": u.mobile, "country": u.country,
        "email_verified": u.email_verified_at is not None, "totp_enabled": u.totp_enabled,
        "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
    }


def _me(db, user: User, session=None) -> dict:
    out: dict = {"user": _user_dict(user), "onboarding": None, "workspace": None}
    if session is not None and session.active_tenant_id is not None:
        out["workspace"] = workspace_summary(db, user, session)
    if out["workspace"] is None:
        out["onboarding"] = onboarding.state(db, user)
    return out


@router.post("/register", status_code=201)
def register(body: RegisterIn, response: Response, db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    if body.password != body.confirm_password:
        raise ValidationFailed(fields={"confirm_password": "The two passwords do not match."})
    user, issued = auth_svc.register(
        db, full_name=body.full_name, email=body.email, mobile=body.mobile, password=body.password,
        country=body.country, accept_terms=body.accept_terms, meta=meta,
    )
    set_session_cookies(response, issued)
    bg.add_task(deliver_pending)
    return _me(db, user)


@router.post("/verify-email")
def verify_email(body: VerifyIn, request: Request, db: DbSession, meta: Meta) -> dict:
    if body.token:
        user = auth_svc.verify_email_token(db, body.token, meta)
        return {"verified": True, "email": user.email}
    if body.otp:
        resolved = auth_svc.resolve_user_session(db, request.cookies.get(SESSION_COOKIE))
        if resolved is None:
            raise ValidationFailed("Please sign in again to enter your code, or use the link from your email.", code="session_required")
        session, user = resolved
        set_context(db, user_id=user.id)
        auth_svc.verify_email_otp(db, user, body.otp, meta)
        return {"verified": True, "email": user.email}
    raise ValidationFailed(fields={"otp": "Enter the 6-digit code from your email."})


@router.post("/resend-verification", status_code=202)
def resend_verification(auth: Annotated[ClientAuth, Depends(require_user)], db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    auth_svc.resend_verification(db, auth.user, meta)
    bg.add_task(deliver_pending)
    return {"sent": True, "cooldown_seconds": settings.resend_cooldown_seconds}


@router.post("/login")
def login(body: LoginIn, response: Response, db: DbSession, meta: Meta) -> dict:
    user, issued = auth_svc.login(db, email=body.email, password=body.password, remember=body.remember,
                                  totp_code=body.totp_code, meta=meta)
    set_session_cookies(response, issued)
    resolved = auth_svc.resolve_user_session(db, issued.token)
    return _me(db, user, resolved[0] if resolved else None)


@router.post("/logout")
def logout(auth: Annotated[ClientAuth, Depends(require_user)], response: Response, db: DbSession, meta: Meta) -> dict:
    auth_svc.logout(db, auth.session, auth.user, meta)
    clear_session_cookies(response)
    return {"signed_out": True}


@router.get("/me")
def me(auth: Annotated[ClientAuth, Depends(require_user)], db: DbSession) -> dict:
    return _me(db, auth.user, auth.session)


@router.post("/forgot-password", status_code=202)
def forgot_password(body: EmailIn, db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    auth_svc.forgot_password(db, body.email, meta)
    bg.add_task(deliver_pending)
    return {"message": "If an account exists for this email, a reset link has been sent."}


@router.post("/reset-password")
def reset_password(body: ResetIn, db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    auth_svc.reset_password(db, body.token, body.password, meta)
    bg.add_task(deliver_pending)
    return {"reset": True}


@router.post("/change-password")
def change_password(body: ChangePasswordIn, auth: Annotated[ClientAuth, Depends(require_user)], db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    auth_svc.change_password(db, auth.user, auth.session, body.current_password, body.new_password, meta)
    bg.add_task(deliver_pending)
    return {"changed": True}


@router.post("/2fa/setup")
def totp_setup(auth: Annotated[ClientAuth, Depends(require_user)]) -> dict:
    secret, uri = auth_svc.totp_begin(auth.user)
    return {"secret": secret, "otpauth_uri": uri}


@router.post("/2fa/enable")
def totp_enable(body: CodeIn, auth: Annotated[ClientAuth, Depends(require_user)]) -> dict:
    auth_svc.totp_enable(auth.user, body.code)
    return {"enabled": True}


@router.post("/2fa/disable")
def totp_disable(body: PasswordIn, auth: Annotated[ClientAuth, Depends(require_user)]) -> dict:
    auth_svc.totp_disable(auth.user, body.password)
    return {"enabled": False}

"""Authentication for end users (clients) and eGhai staff (admin). Two separate identity stores, one set of primitives."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import timedelta

import pyotp
from email_validator import EmailNotValidError, validate_email
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core import ratelimit
from app.core.config import settings
from app.core.db import session_scope, set_context
from app.core.errors import Conflict, NotFound, RateLimited, Unauthenticated, ValidationFailed
from app.core.security import (
    DUMMY_HASH, decrypt_secret, encrypt_secret, hash_otp, hash_password, needs_rehash, new_otp, new_token,
    password_problems, safe_equal, sha256_hex, verify_password,
)
from app.models.identity import (
    AdminSession, AdminUser, EmailVerification, PasswordResetToken, User, UserSession,
)
from app.models.ops import OnboardingDraft
from app.models.tenancy import Company, CompanyUser, Tenant, TenantMember
from app.services import audit
from app.services.common import Actor, RequestMeta, utcnow
from app.services.email import queue_email

TERMS_VERSION = "2026-12"
VERIFY_HOURS = 24
RESET_MINUTES = 60


@dataclass
class IssuedSession:
    token: str
    csrf: str
    max_age_seconds: int | None  # None => browser-session cookie


def normalize_email(email: str) -> str:
    try:
        return validate_email(email.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise ValidationFailed(fields={"email": "Enter a valid email address."}) from exc


# ----------------------------------------------------------------------------------------------- sessions
def _lifetimes(admin: bool, remember: bool) -> tuple[timedelta, timedelta]:
    if admin:
        return timedelta(minutes=settings.admin_session_idle_minutes), timedelta(hours=settings.admin_session_absolute_hours)
    idle = timedelta(minutes=settings.session_idle_minutes)
    absolute = timedelta(days=settings.session_remember_days) if remember else timedelta(hours=settings.session_absolute_hours)
    return idle, absolute


def create_user_session(
    db: Session, user: User, *, remember: bool, meta: RequestMeta, tenant_id: uuid.UUID | None = None,
    company_id: uuid.UUID | None = None,
) -> IssuedSession:
    idle, absolute = _lifetimes(False, remember)
    now = utcnow()
    token, csrf = new_token(), new_token(24)
    db.add(UserSession(
        user_id=user.id, token_hash=sha256_hex(token), csrf_hash=sha256_hex(csrf), remember=remember,
        active_tenant_id=tenant_id, active_company_id=company_id, expires_at=now + min(idle, absolute),
        absolute_expires_at=now + absolute, ip=meta.ip, user_agent=(meta.user_agent or "")[:300] or None,
    ))
    db.flush()
    return IssuedSession(token, csrf, int(absolute.total_seconds()) if remember else None)


def create_admin_session(db: Session, admin: AdminUser, *, meta: RequestMeta) -> IssuedSession:
    idle, absolute = _lifetimes(True, False)
    now = utcnow()
    token, csrf = new_token(), new_token(24)
    db.add(AdminSession(
        admin_user_id=admin.id, token_hash=sha256_hex(token), csrf_hash=sha256_hex(csrf),
        expires_at=now + min(idle, absolute), absolute_expires_at=now + absolute, ip=meta.ip,
        user_agent=(meta.user_agent or "")[:300] or None,
    ))
    db.flush()
    return IssuedSession(token, csrf, None)


def resolve_user_session(db: Session, token: str | None) -> tuple[UserSession, User] | None:
    if not token:
        return None
    s = db.execute(select(UserSession).where(UserSession.token_hash == sha256_hex(token))).scalar_one_or_none()
    now = utcnow()
    if s is None or s.revoked_at is not None or s.expires_at <= now or s.absolute_expires_at <= now:
        return None
    user = db.get(User, s.user_id)
    if user is None or user.status != "active":
        return None
    if (now - s.last_seen_at) > timedelta(minutes=1):  # rolling idle timeout, write at most once a minute
        idle, _ = _lifetimes(False, s.remember)
        s.last_seen_at = now
        s.expires_at = min(now + idle, s.absolute_expires_at)
    return s, user


def resolve_admin_session(db: Session, token: str | None) -> tuple[AdminSession, AdminUser] | None:
    if not token:
        return None
    s = db.execute(select(AdminSession).where(AdminSession.token_hash == sha256_hex(token))).scalar_one_or_none()
    now = utcnow()
    if s is None or s.revoked_at is not None or s.expires_at <= now or s.absolute_expires_at <= now:
        return None
    admin = db.get(AdminUser, s.admin_user_id)
    if admin is None or admin.status != "active":
        return None
    if (now - s.last_seen_at) > timedelta(minutes=1):
        idle, _ = _lifetimes(True, False)
        s.last_seen_at = now
        s.expires_at = min(now + idle, s.absolute_expires_at)
    return s, admin


def csrf_ok(session: UserSession | AdminSession, header_value: str | None) -> bool:
    return bool(header_value) and safe_equal(sha256_hex(header_value), session.csrf_hash)  # type: ignore[arg-type]


def revoke_user_sessions(db: Session, user_id: uuid.UUID, *, except_id: uuid.UUID | None = None) -> None:
    q = update(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
    if except_id:
        q = q.where(UserSession.id != except_id)
    db.execute(q.values(revoked_at=utcnow()))


# ----------------------------------------------------------------------------------------------- registration
def register(
    db: Session, *, full_name: str, email: str, mobile: str | None, password: str, country: str,
    accept_terms: bool, meta: RequestMeta,
) -> tuple[User, IssuedSession]:
    email_n = normalize_email(email)
    name = " ".join(full_name.split())
    errors: dict[str, str] = {}
    if len(name) < 2:
        errors["full_name"] = "Enter your full name."
    if not accept_terms:
        errors["accept_terms"] = "Please accept the Terms and Privacy Policy to continue."
    problems = password_problems(password, email=email_n, name=name)
    if problems:
        errors["password"] = " ".join(problems)
    if errors:
        raise ValidationFailed(fields=errors)

    ratelimit.enforce(db, "register", limit=settings.register_max_per_ip_hour, window=timedelta(hours=1), ip=meta.ip,
                      message="Too many sign-up attempts from this network. Please try again later.")
    ratelimit.record("register", subject=email_n, ip=meta.ip)

    exists = db.execute(select(User.id).where(func.lower(User.email) == email_n)).first()
    if exists:
        # Deliberate usability trade-off (documented in SECURITY.md): sign-up tells the visitor the address is taken.
        raise Conflict("An account with this email already exists. Sign in or reset your password.", code="email_taken",
                       fields={"email": "An account with this email already exists."})
    user = User(
        email=email_n, password_hash=hash_password(password), full_name=name, mobile=(mobile or "").strip() or None,
        country=country.upper()[:2], terms_accepted_at=utcnow(), terms_version=TERMS_VERSION,
    )
    db.add(user)
    db.flush()
    set_context(db, user_id=user.id)  # RLS: the onboarding draft belongs to this user
    db.add(OnboardingDraft(user_id=user.id))
    send_verification(db, user)
    audit.append(db, actor=Actor("user", user.id, user.email), action="auth.registered", entity_type="user",
                 entity_id=user.id, summary={"terms_version": TERMS_VERSION, "country": user.country}, meta=meta)
    return user, create_user_session(db, user, remember=False, meta=meta)


def send_verification(db: Session, user: User) -> None:
    """Invalidate older codes and email a fresh link + 6-digit OTP."""
    now = utcnow()
    db.execute(update(EmailVerification).where(EmailVerification.user_id == user.id, EmailVerification.consumed_at.is_(None))
               .values(consumed_at=now))
    token, otp = new_token(), new_otp()
    db.add(EmailVerification(
        user_id=user.id, token_hash=sha256_hex(token), otp_hash=hash_otp(str(user.id), otp),
        expires_at=now + timedelta(hours=VERIFY_HOURS),
    ))
    queue_email(db, to=user.email, template_key="verify_email", variables={
        "name": user.full_name.split()[0], "otp": otp, "hours": VERIFY_HOURS,
        "link": f"{settings.app_base_url}/verify-email?token={token}",
    })


def resend_verification(db: Session, user: User, meta: RequestMeta) -> None:
    if user.email_verified_at:
        raise Conflict("Your email is already verified.", code="already_verified")
    last = db.execute(select(func.max(EmailVerification.created_at)).where(EmailVerification.user_id == user.id)).scalar_one()
    if last and (utcnow() - last) < timedelta(seconds=settings.resend_cooldown_seconds):
        wait = settings.resend_cooldown_seconds - int((utcnow() - last).total_seconds())
        raise RateLimited(f"Please wait {wait} seconds before requesting another code.", headers={"Retry-After": str(wait)})
    ratelimit.enforce(db, "resend", limit=6, window=timedelta(hours=1), subject=user.email)
    ratelimit.record("resend", subject=user.email, ip=meta.ip)
    send_verification(db, user)


def _mark_verified(db: Session, user: User, v: EmailVerification, meta: RequestMeta) -> None:
    now = utcnow()
    v.consumed_at = now
    user.email_verified_at = now
    audit.append(db, actor=Actor("user", user.id, user.email), action="auth.email_verified", entity_type="user",
                 entity_id=user.id, meta=meta)


def verify_email_token(db: Session, token: str, meta: RequestMeta) -> User:
    ratelimit.enforce(db, "verify", limit=30, window=timedelta(hours=1), ip=meta.ip)
    ratelimit.record("verify", ip=meta.ip)
    v = db.execute(select(EmailVerification).where(EmailVerification.token_hash == sha256_hex(token.strip()))).scalar_one_or_none()
    if v is None or v.consumed_at is not None or v.expires_at <= utcnow():
        raise ValidationFailed("This verification link is invalid or has expired. Request a new one.", code="invalid_token")
    user = db.get(User, v.user_id)
    if user is None:
        raise ValidationFailed("This verification link is invalid or has expired.", code="invalid_token")
    _mark_verified(db, user, v, meta)
    return user


def verify_email_otp(db: Session, user: User, otp: str, meta: RequestMeta) -> User:
    v = db.execute(
        select(EmailVerification).where(EmailVerification.user_id == user.id, EmailVerification.consumed_at.is_(None))
        .order_by(EmailVerification.created_at.desc()).limit(1)
    ).scalar_one_or_none()
    if v is None or v.expires_at <= utcnow():
        raise ValidationFailed("This code has expired. Request a new one.", code="invalid_otp")
    if v.attempts >= settings.verify_max_attempts:
        raise RateLimited("Too many incorrect codes. Request a new code.", code="otp_attempts_exceeded")
    if not safe_equal(v.otp_hash, hash_otp(str(user.id), otp.strip())):
        with session_scope() as s:  # persist the failed attempt even though this request ends in an error
            s.execute(update(EmailVerification).where(EmailVerification.id == v.id).values(attempts=EmailVerification.attempts + 1))
        raise ValidationFailed("That code is not correct.", code="invalid_otp", fields={"otp": "That code is not correct."})
    _mark_verified(db, user, v, meta)
    return user


# ----------------------------------------------------------------------------------------------- login / logout
def _record_failed_login(email: str, meta: RequestMeta, reason: str, actor_id: uuid.UUID | None = None, admin: bool = False) -> None:
    ratelimit.record("admin_login" if admin else "login", subject=email, ip=meta.ip, success=False)
    with session_scope(platform=True) as s:
        audit.append(s, actor=Actor("admin" if admin else "user", actor_id, email),
                     action="admin.login_failed" if admin else "auth.login_failed",
                     summary={"reason": reason}, meta=meta)


def _check_lockout(db: Session, email: str, meta: RequestMeta, event: str) -> None:
    window = timedelta(minutes=settings.login_lockout_minutes)
    # failures only count since the last successful sign-in, so a good login resets the counter
    last_ok = ratelimit.last_success(db, event, subject=email)
    if ratelimit.count_recent(db, event, window=window, subject=email, success=False, after=last_ok) >= settings.login_max_failures:
        raise RateLimited(
            f"Too many failed attempts. Try again in {settings.login_lockout_minutes} minutes or reset your password.",
            code="account_locked", headers={"Retry-After": str(int(window.total_seconds()))},
        )
    if meta.ip and ratelimit.count_recent(db, event, window=window, ip=meta.ip, success=False) >= settings.login_max_failures * 6:
        raise RateLimited("Too many failed attempts from this network. Please wait and try again.",
                          headers={"Retry-After": str(int(window.total_seconds()))})


def _verify_totp(secret_enc: str | None, code: str | None) -> bool:
    secret = decrypt_secret(secret_enc) if secret_enc else None
    return bool(secret and code and pyotp.TOTP(secret).verify(code.strip().replace(" ", ""), valid_window=1))


def login(
    db: Session, *, email: str, password: str, remember: bool, totp_code: str | None, meta: RequestMeta,
) -> tuple[User, IssuedSession]:
    email_n = email.strip().lower()
    _check_lockout(db, email_n, meta, "login")
    user = db.execute(select(User).where(func.lower(User.email) == email_n)).scalar_one_or_none()
    ok = verify_password(user.password_hash if user else DUMMY_HASH, password)  # equal work whether or not the user exists
    if not user or not ok or user.status != "active":
        _record_failed_login(email_n, meta, "bad_credentials", user.id if user else None)
        raise Unauthenticated("Incorrect email or password.", code="invalid_credentials")
    if user.totp_enabled:
        if not totp_code:
            raise Unauthenticated("Enter the 6-digit code from your authenticator app.", code="totp_required")
        if not _verify_totp(user.totp_secret_enc, totp_code):
            _record_failed_login(email_n, meta, "bad_totp", user.id)
            raise Unauthenticated("That authenticator code is not correct.", code="invalid_totp")
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.last_login_at = utcnow()
    tenant_id, company_id = default_context(db, user)
    issued = create_user_session(db, user, remember=remember, meta=meta, tenant_id=tenant_id, company_id=company_id)
    ratelimit.record("login", subject=email_n, ip=meta.ip, success=True)
    _audit_login(db, user, tenant_id, meta, "auth.login")
    return user, issued


def _audit_login(db: Session, user: User, tenant_id: uuid.UUID | None, meta: RequestMeta, action: str) -> None:
    if tenant_id:  # recorded in the tenant's own chain so the owner can see sign-ins
        set_context(db, user_id=user.id, tenant_id=tenant_id)
        audit.append(db, actor=Actor("user", user.id, user.email), action=action, tenant_id=tenant_id,
                     entity_type="user", entity_id=user.id, meta=meta)
    else:
        _audit_platform(user, action, meta)


def _audit_platform(user: User, action: str, meta: RequestMeta) -> None:
    with session_scope(platform=True) as s:
        audit.append(s, actor=Actor("user", user.id, user.email), action=action, entity_type="user", entity_id=user.id, meta=meta)


def default_context(db: Session, user: User) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    """First active membership (owners first) and the first company the user can access."""
    set_context(db, user_id=user.id)  # RLS: tenant_members is visible to its own user
    m = db.execute(
        select(TenantMember).where(TenantMember.user_id == user.id, TenantMember.status == "active")
        .order_by(TenantMember.is_owner.desc(), TenantMember.created_at).limit(1)
    ).scalar_one_or_none()
    if m is None:
        return None, None
    set_context(db, user_id=user.id, tenant_id=m.tenant_id)
    cu = db.execute(
        select(CompanyUser.company_id).where(CompanyUser.user_id == user.id, CompanyUser.status == "active")
        .join(Company, Company.id == CompanyUser.company_id).order_by(Company.is_primary.desc(), Company.created_at).limit(1)
    ).first()
    return m.tenant_id, (cu[0] if cu else None)


def logout(db: Session, session: UserSession, user: User, meta: RequestMeta) -> None:
    from app.services.workspace import enter_tenant  # local import: workspace imports auth-adjacent models

    session.revoked_at = utcnow()
    tenant_id = session.active_tenant_id if enter_tenant(db, user, session.active_tenant_id) else None
    audit.append(db, actor=Actor("user", user.id, user.email), action="auth.logout", tenant_id=tenant_id,
                 entity_type="user", entity_id=user.id, meta=meta)


# ----------------------------------------------------------------------------------------------- passwords
def forgot_password(db: Session, email: str, meta: RequestMeta) -> None:
    """Always succeeds from the caller's point of view (no account enumeration)."""
    email_n = email.strip().lower()
    ratelimit.enforce(db, "forgot", limit=5, window=timedelta(hours=1), subject=email_n)
    ratelimit.enforce(db, "forgot", limit=20, window=timedelta(hours=1), ip=meta.ip)
    ratelimit.record("forgot", subject=email_n, ip=meta.ip)
    user = db.execute(select(User).where(func.lower(User.email) == email_n)).scalar_one_or_none()
    if user is None or user.status != "active":
        return
    _issue_reset(db, "user", user.id, user.email, user.full_name, "password_reset", meta)


def _issue_reset(db: Session, subject_type: str, subject_id: uuid.UUID, email: str, name: str, template: str, meta: RequestMeta) -> None:
    token = new_token()
    db.add(PasswordResetToken(
        subject_type=subject_type, subject_id=subject_id, token_hash=sha256_hex(token), requested_ip=meta.ip,
        expires_at=utcnow() + timedelta(minutes=RESET_MINUTES),
    ))
    path = "/admin/reset-password" if subject_type == "admin" else "/reset-password"
    queue_email(db, to=email, template_key=template, variables={
        "name": name.split()[0], "minutes": RESET_MINUTES, "link": f"{settings.app_base_url}{path}?token={token}",
    })


def reset_password(db: Session, token: str, new_password: str, meta: RequestMeta, *, admin: bool = False) -> None:
    row = db.execute(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == sha256_hex(token.strip()))
    ).scalar_one_or_none()
    subject_type = "admin" if admin else "user"
    if row is None or row.consumed_at is not None or row.expires_at <= utcnow() or row.subject_type != subject_type:
        raise ValidationFailed("This reset link is invalid or has expired. Request a new one.", code="invalid_token")
    subj = db.get(AdminUser if admin else User, row.subject_id)
    if subj is None:
        raise ValidationFailed("This reset link is invalid or has expired.", code="invalid_token")
    problems = password_problems(new_password, email=subj.email, name=subj.full_name)
    if problems:
        raise ValidationFailed(fields={"password": " ".join(problems)})
    subj.password_hash = hash_password(new_password)
    row.consumed_at = utcnow()
    if admin:
        db.execute(update(AdminSession).where(AdminSession.admin_user_id == subj.id, AdminSession.revoked_at.is_(None)).values(revoked_at=utcnow()))
        with session_scope(platform=True) as s:
            audit.append(s, actor=Actor("admin", subj.id, subj.email), action="admin.password_reset", entity_type="admin_user", entity_id=subj.id, meta=meta)
    else:
        revoke_user_sessions(db, subj.id)  # a password reset signs the account out everywhere
        queue_email(db, to=subj.email, template_key="password_changed", variables={
            "name": subj.full_name.split()[0], "link": f"{settings.app_base_url}/forgot-password"})
        with session_scope(platform=True) as s:
            audit.append(s, actor=Actor("user", subj.id, subj.email), action="auth.password_reset", entity_type="user", entity_id=subj.id, meta=meta)


def change_password(db: Session, user: User, session: UserSession, current: str, new: str, meta: RequestMeta) -> None:
    if not verify_password(user.password_hash, current):
        raise ValidationFailed(fields={"current_password": "Your current password is not correct."})
    problems = password_problems(new, email=user.email, name=user.full_name)
    if problems:
        raise ValidationFailed(fields={"new_password": " ".join(problems)})
    user.password_hash = hash_password(new)
    revoke_user_sessions(db, user.id, except_id=session.id)
    queue_email(db, to=user.email, template_key="password_changed", variables={
        "name": user.full_name.split()[0], "link": f"{settings.app_base_url}/forgot-password"})
    with session_scope(platform=True) as s:
        audit.append(s, actor=Actor("user", user.id, user.email), action="auth.password_changed", entity_type="user", entity_id=user.id, meta=meta)


# ----------------------------------------------------------------------------------------------- TOTP (shared)
def totp_begin(subject: User | AdminUser) -> tuple[str, str]:
    """Create a pending secret (not enabled until confirmed with a valid code). Returns (secret, otpauth_uri)."""
    secret = pyotp.random_base32()
    subject.totp_secret_enc = encrypt_secret(secret)
    subject.totp_enabled = False
    uri = pyotp.TOTP(secret).provisioning_uri(name=subject.email, issuer_name="eGhai Books")
    return secret, uri


def totp_enable(subject: User | AdminUser, code: str) -> None:
    if not subject.totp_secret_enc:
        raise ValidationFailed("Start 2FA setup first.", code="totp_not_started")
    if not _verify_totp(subject.totp_secret_enc, code):
        raise ValidationFailed(fields={"code": "That code is not correct. Check your device clock and try again."})
    subject.totp_enabled = True


def totp_disable(subject: User | AdminUser, password: str) -> None:
    if not verify_password(subject.password_hash, password):
        raise ValidationFailed(fields={"password": "Your password is not correct."})
    subject.totp_enabled, subject.totp_secret_enc = False, None


# ----------------------------------------------------------------------------------------------- admin login
def admin_login(db: Session, *, email: str, password: str, totp_code: str | None, meta: RequestMeta) -> tuple[AdminUser, IssuedSession]:
    email_n = email.strip().lower()
    _check_lockout(db, email_n, meta, "admin_login")
    admin = db.execute(select(AdminUser).where(func.lower(AdminUser.email) == email_n)).scalar_one_or_none()
    ok = verify_password(admin.password_hash if admin else DUMMY_HASH, password)
    if not admin or not ok or admin.status != "active":
        _record_failed_login(email_n, meta, "bad_credentials", admin.id if admin else None, admin=True)
        raise Unauthenticated("Incorrect email or password.", code="invalid_credentials")
    if admin.totp_enabled:
        if not totp_code:
            raise Unauthenticated("Enter the 6-digit code from your authenticator app.", code="totp_required")
        if not _verify_totp(admin.totp_secret_enc, totp_code):
            _record_failed_login(email_n, meta, "bad_totp", admin.id, admin=True)
            raise Unauthenticated("That authenticator code is not correct.", code="invalid_totp")
    # If ADMIN_REQUIRE_2FA is on and the admin has not enrolled yet, the session is still issued so they can reach the
    # enrolment screen; the `require_admin` dependency then refuses every other admin endpoint (see api/deps.py).
    if needs_rehash(admin.password_hash):
        admin.password_hash = hash_password(password)
    admin.last_login_at = utcnow()
    issued = create_admin_session(db, admin, meta=meta)
    ratelimit.record("admin_login", subject=email_n, ip=meta.ip, success=True)
    set_context(db, platform=True)
    audit.append(db, actor=Actor("admin", admin.id, admin.email), action="admin.login", entity_type="admin_user",
                 entity_id=admin.id, meta=meta)
    return admin, issued


def create_admin_user(db: Session, *, email: str, full_name: str, password: str, role: str, created_by: uuid.UUID | None = None) -> AdminUser:
    email_n = normalize_email(email)
    problems = password_problems(password, email=email_n, name=full_name)
    if problems:
        raise ValidationFailed(fields={"password": " ".join(problems)})
    if db.execute(select(AdminUser.id).where(func.lower(AdminUser.email) == email_n)).first():
        raise Conflict("An admin with this email already exists.")
    admin = AdminUser(email=email_n, full_name=full_name.strip(), password_hash=hash_password(password), role=role, created_by=created_by)
    db.add(admin)
    db.flush()
    return admin


def admin_requires_2fa_enrolment(admin: AdminUser) -> bool:
    return settings.admin_require_2fa and not admin.totp_enabled

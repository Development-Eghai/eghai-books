"""Request dependencies: authentication, CSRF, tenant context (RLS), permissions and licence guards.

Tenant identity ALWAYS comes from the server-side session row, never from a client-supplied header or body field.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Annotated, Callable

from fastapi import Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db, set_context
from app.core.errors import Forbidden, NotFound, PermissionDenied, Unauthenticated
from app.domain import permissions as perms
from app.models.identity import AdminSession, AdminUser, User, UserSession
from app.models.tenancy import Company, CompanyUser, RolePermission, Tenant, TenantMember
from app.integrations import one
from app.services import auth as auth_svc
from app.services import licensing
from app.services.common import RequestMeta

SESSION_COOKIE = "eghai_session"
CSRF_COOKIE = "eghai_csrf"
ADMIN_SESSION_COOKIE = "eghai_admin_session"
ADMIN_CSRF_COOKIE = "eghai_admin_csrf"
CSRF_HEADER = "x-csrf-token"
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}

DbSession = Annotated[Session, Depends(get_db, scope="function")]


def request_meta(request: Request) -> RequestMeta:
    return RequestMeta(
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        request_id=getattr(request.state, "request_id", None),
    )


Meta = Annotated[RequestMeta, Depends(request_meta)]


# ----------------------------------------------------------------------------------------------- cookies
def _cookie_kwargs() -> dict:
    return {"secure": settings.cookie_secure, "samesite": "lax", "path": "/", "domain": settings.cookie_domain or None}


def set_session_cookies(response: Response, issued: auth_svc.IssuedSession, *, admin: bool = False) -> None:
    s_name, c_name = (ADMIN_SESSION_COOKIE, ADMIN_CSRF_COOKIE) if admin else (SESSION_COOKIE, CSRF_COOKIE)
    response.set_cookie(s_name, issued.token, max_age=issued.max_age_seconds, httponly=True, **_cookie_kwargs())
    response.set_cookie(c_name, issued.csrf, max_age=issued.max_age_seconds, httponly=False, **_cookie_kwargs())


def clear_session_cookies(response: Response, *, admin: bool = False) -> None:
    for name in ((ADMIN_SESSION_COOKIE, ADMIN_CSRF_COOKIE) if admin else (SESSION_COOKIE, CSRF_COOKIE)):
        response.delete_cookie(name, path="/", domain=settings.cookie_domain or None)


# ----------------------------------------------------------------------------------------------- client auth
@dataclass
class ClientAuth:
    user: User
    session: UserSession
    meta: RequestMeta


@dataclass
class TenantAuth(ClientAuth):
    tenant: Tenant = None  # type: ignore[assignment]
    member: TenantMember = None  # type: ignore[assignment]
    permissions: frozenset[str] = field(default_factory=frozenset)
    company: Company | None = None
    ent: licensing.Entitlements = None  # type: ignore[assignment]

    @property
    def tenant_id(self) -> uuid.UUID:
        return self.tenant.id


def require_user(request: Request, db: DbSession, meta: Meta) -> ClientAuth:
    resolved = auth_svc.resolve_user_session(db, request.cookies.get(SESSION_COOKIE))
    if resolved is None:
        raise Unauthenticated()
    session, user = resolved
    if request.method in UNSAFE and not auth_svc.csrf_ok(session, request.headers.get(CSRF_HEADER)):
        raise Forbidden("Your session security token is missing or expired. Refresh the page and try again.", code="csrf_failed")
    # Only the USER context is set here. The tenant context is added by `_tenant_auth` AFTER membership is verified,
    # so a removed member can never run queries inside a tenant the session still points at.
    set_context(db, user_id=user.id)
    return ClientAuth(user=user, session=session, meta=meta)


def require_verified_user(auth: Annotated[ClientAuth, Depends(require_user)]) -> ClientAuth:
    if auth.user.email_verified_at is None:
        raise Forbidden("Please verify your email address to continue.", code="email_not_verified")
    return auth


def _permissions_for(db: Session, member: TenantMember) -> frozenset[str]:
    if member.system_role:
        return perms.system_role_permissions(member.system_role)
    rows = db.execute(select(RolePermission.permission).where(RolePermission.role_id == member.custom_role_id)).scalars()
    return frozenset(rows)


def _tenant_auth(db: DbSession, auth: Annotated[ClientAuth, Depends(require_verified_user)]) -> TenantAuth:
    tid = auth.session.active_tenant_id
    if tid is None:
        raise Forbidden("Finish setting up your workspace first.", code="setup_incomplete")
    member = db.execute(
        select(TenantMember).where(TenantMember.tenant_id == tid, TenantMember.user_id == auth.user.id)
    ).scalar_one_or_none()
    if member is None or member.status != "active":
        raise Forbidden("You no longer have access to this business.", code="membership_revoked")
    set_context(db, user_id=auth.user.id, tenant_id=tid)  # membership verified -> enter the tenant
    tenant = db.get(Tenant, tid)
    if tenant is None:
        raise NotFound("Business not found.")
    company = None
    cid = auth.session.active_company_id
    if cid is not None:  # the active company must be one this user is entitled to (re-verified on every request)
        cu = db.execute(select(CompanyUser).where(
            CompanyUser.company_id == cid, CompanyUser.user_id == auth.user.id, CompanyUser.status == "active")).scalar_one_or_none()
        if cu is not None or member.is_owner or member.system_role == "administrator":
            company = db.get(Company, cid)
    ent = one.entitlements().get_entitlements(db, tid)   # eGhai One seam: local licences today (integrations/one.py)
    return TenantAuth(user=auth.user, session=auth.session, meta=auth.meta, tenant=tenant, member=member,
                      permissions=_permissions_for(db, member), company=company, ent=ent)


def tenant_ctx(
    permission: str | None = None, *, write: bool = False, feature: str | None = None, allow_restricted: bool = False
) -> Callable[..., TenantAuth]:
    """Dependency factory: permission + licence checks for a tenant-scoped route.

    `write=True`  -> blocked when the licence is expired (read-only policy) or the account is suspended.
    `allow_restricted=True` -> billing / subscription / support / export screens that must stay reachable.
    """

    def dep(auth: Annotated[TenantAuth, Depends(_tenant_auth)]) -> TenantAuth:
        licensing.require_readable(auth.ent, allow_restricted=allow_restricted)
        if permission and not perms.has_permission(auth.permissions, permission):
            raise PermissionDenied(extra={"permission": permission})
        if write:
            licensing.require_writable(auth.ent, allow_restricted=allow_restricted)
        if feature:
            licensing.require_feature(auth.ent, feature)
        return auth

    return dep


# ----------------------------------------------------------------------------------------------- admin auth
@dataclass
class AdminAuth:
    admin: AdminUser
    session: AdminSession
    meta: RequestMeta


def _admin_session(request: Request, db: DbSession, meta: Meta) -> AdminAuth:
    resolved = auth_svc.resolve_admin_session(db, request.cookies.get(ADMIN_SESSION_COOKIE))
    if resolved is None:
        raise Unauthenticated("Please sign in to the admin console.")
    session, admin = resolved
    if request.method in UNSAFE and not auth_svc.csrf_ok(session, request.headers.get(CSRF_HEADER)):
        raise Forbidden("Your session security token is missing or expired. Refresh the page and try again.", code="csrf_failed")
    set_context(db, platform=True)  # admin console runs in platform scope (see RLS policy matrix)
    return AdminAuth(admin=admin, session=session, meta=meta)


def admin_ctx(permission: str | None = None, *, allow_unenrolled: bool = False) -> Callable[..., AdminAuth]:
    def dep(auth: Annotated[AdminAuth, Depends(_admin_session)]) -> AdminAuth:
        if not allow_unenrolled and auth_svc.admin_requires_2fa_enrolment(auth.admin):
            raise Forbidden("Set up two-factor authentication to use the admin console.", code="2fa_enrolment_required")
        if permission and not perms.admin_has(auth.admin.role, permission):
            raise PermissionDenied(extra={"permission": permission})
        return auth

    return dep

"""The signed-in user's workspace context: memberships, active company/branch, permissions, licence state, switching."""
from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import set_context
from app.core.errors import Forbidden, NotFound
from app.domain import permissions as perms
from app.models.identity import User, UserSession
from app.models.tenancy import Branch, Company, CompanyUser, RolePermission, Role, Tenant, TenantMember
from app.services import company_logo, licensing


def enter_tenant(db: Session, user: User, tenant_id: uuid.UUID | None) -> TenantMember | None:
    """Verify the user's ACTIVE membership of `tenant_id` and only then set the tenant RLS context. Returns None if the
    user has no (or no longer has) access - callers must then stay outside the tenant."""
    if tenant_id is None:
        return None
    set_context(db, user_id=user.id)
    member = db.execute(select(TenantMember).where(TenantMember.tenant_id == tenant_id, TenantMember.user_id == user.id,
                                                   TenantMember.status == "active")).scalar_one_or_none()
    if member is not None:
        set_context(db, user_id=user.id, tenant_id=tenant_id)
    return member


def role_label(db: Session, member: TenantMember) -> tuple[str, str]:
    if member.system_role:
        return member.system_role, perms.SYSTEM_ROLES[member.system_role]["label"]
    role = db.get(Role, member.custom_role_id)
    return f"custom:{member.custom_role_id}", role.name if role else "Custom role"


def member_permissions(db: Session, member: TenantMember) -> frozenset[str]:
    if member.system_role:
        return perms.system_role_permissions(member.system_role)
    return frozenset(db.execute(select(RolePermission.permission).where(RolePermission.role_id == member.custom_role_id)).scalars())


def accessible_companies(db: Session, user: User, member: TenantMember) -> list[Company]:
    """Owners/administrators see every company in the tenant; others only companies they were granted."""
    q = select(Company).where(Company.tenant_id == member.tenant_id, Company.status == "active")
    if not (member.is_owner or member.system_role == "administrator"):
        q = q.join(CompanyUser, CompanyUser.company_id == Company.id).where(
            CompanyUser.user_id == user.id, CompanyUser.status == "active")
    return list(db.execute(q.order_by(Company.is_primary.desc(), Company.created_at)).scalars())


def company_dict(c: Company) -> dict:
    return {
        "id": str(c.id), "name": c.name, "is_primary": c.is_primary, "industry": c.industry, "city": c.city,
        "state_code": c.state_code, "base_currency": c.base_currency, "fy_start_month": c.fy_start_month,
        "gst_registered": c.gst_registered, "timezone": c.timezone, "language": c.language,
    }


def workspace_summary(db: Session, user: User, session: UserSession) -> dict | None:
    rows = db.execute(
        select(TenantMember, Tenant).join(Tenant, Tenant.id == TenantMember.tenant_id)
        .where(TenantMember.user_id == user.id, TenantMember.status == "active").order_by(Tenant.name)
    ).all()
    if not rows:
        return None
    by_tenant = {t.id: (m, t) for m, t in rows}
    tid = session.active_tenant_id if session.active_tenant_id in by_tenant else None
    if tid is None:
        return {"tenants": [_tenant_ref(m, t, db) for m, t in rows], "active": None}
    member, tenant = by_tenant[tid]
    set_context(db, user_id=user.id, tenant_id=tid)  # membership verified above
    companies = accessible_companies(db, user, member)
    company = next((c for c in companies if c.id == session.active_company_id), companies[0] if companies else None)
    branches = []
    if company is not None:
        branches = list(db.execute(select(Branch).where(Branch.company_id == company.id, Branch.status == "active")
                                   .order_by(Branch.is_head_office.desc(), Branch.name)).scalars())
    ent = licensing.evaluate(db, tid)
    role_key, label = role_label(db, member)
    granted = member_permissions(db, member)
    return {
        "active": True,
        "tenant": {"id": str(tenant.id), "client_code": tenant.client_code, "name": tenant.name, "status": tenant.status,
                   "approval_status": tenant.approval_status, "setup_status": tenant.setup_status},
        "role": {"key": role_key, "label": label, "is_owner": member.is_owner},
        "permissions": sorted(granted),
        "company": {**company_dict(company), "logo_version": company_logo.version(db, company)} if company else None,
        "companies": [company_dict(c) for c in companies],
        "branches": [{"id": str(b.id), "name": b.name, "code": b.code, "is_head_office": b.is_head_office,
                      "active": b.id == session.active_branch_id} for b in branches],
        "tenants": [_tenant_ref(m, t, db) for m, t in rows],
        "license": {**ent.to_dict(), "usage": licensing.usage(db, tid)},
    }


def _tenant_ref(m: TenantMember, t: Tenant, db: Session) -> dict:
    return {"id": str(t.id), "name": t.name, "client_code": t.client_code,
            "role": perms.SYSTEM_ROLES[m.system_role]["label"] if m.system_role else "Custom role",
            "active": t.status == "active"}


def switch(
    db: Session, user: User, session: UserSession, *, tenant_id: uuid.UUID | None, company_id: uuid.UUID | None,
    branch_id: uuid.UUID | None,
) -> None:
    """Explicit company/branch switcher. Every target is re-verified against the user's memberships."""
    target_tenant = tenant_id or session.active_tenant_id
    if target_tenant is None:
        raise Forbidden("No active business.", code="setup_incomplete")
    set_context(db, user_id=user.id)
    member = db.execute(select(TenantMember).where(TenantMember.tenant_id == target_tenant,
                                                   TenantMember.user_id == user.id,
                                                   TenantMember.status == "active")).scalar_one_or_none()
    if member is None:
        raise NotFound("Business not found.")  # same answer whether it exists or not
    set_context(db, user_id=user.id, tenant_id=target_tenant)
    companies = accessible_companies(db, user, member)
    if tenant_id and tenant_id != session.active_tenant_id:
        company = companies[0] if companies else None
        session.active_company_id, session.active_branch_id = (company.id if company else None), None
    session.active_tenant_id = target_tenant
    if company_id is not None:
        if company_id not in {c.id for c in companies}:
            raise NotFound("Company not found.")
        session.active_company_id = company_id
        session.active_branch_id = None
    if branch_id is not None:
        cid = session.active_company_id
        ok = cid is not None and db.execute(select(Branch.id).where(Branch.id == branch_id, Branch.company_id == cid,
                                                                    Branch.status == "active")).first()
        if not ok:
            raise NotFound("Branch not found.")
        session.active_branch_id = branch_id

"""Users, invitations and custom roles for a tenant. Licence limits (`limit.users`) are enforced here, server-side."""
from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import set_context
from app.core.errors import Conflict, Forbidden, NotFound, ValidationFailed
from app.core.security import new_token, sha256_hex
from app.domain import permissions as perms
from app.models.identity import User, UserSession
from app.models.tenancy import Company, CompanyUser, Role, RolePermission, Tenant, TenantMember, UserInvitation
from app.services import audit, licensing
from app.services.auth import normalize_email
from app.services.common import Actor, RequestMeta, utcnow
from app.services.email import queue_email
from app.services.workspace import role_label

INVITE_DAYS = 7


def _parse_role(db: Session, tenant_id: uuid.UUID, role: str) -> tuple[str | None, uuid.UUID | None]:
    """'accountant' -> ('accountant', None); 'custom:<uuid>' -> (None, uuid). 'owner' can never be assigned."""
    if role.startswith("custom:"):
        try:
            rid = uuid.UUID(role.split(":", 1)[1])
        except ValueError as exc:
            raise ValidationFailed(fields={"role": "Choose a valid role."}) from exc
        if db.get(Role, rid) is None:  # RLS: only this tenant's roles are visible
            raise ValidationFailed(fields={"role": "Choose a valid role."})
        return None, rid
    if role == "owner" or role not in perms.SYSTEM_ROLES or perms.SYSTEM_ROLES[role].get("hidden"):
        raise ValidationFailed(fields={"role": "Choose a valid role. The Owner role cannot be assigned."})
    return role, None


def list_members(db: Session, tenant_id: uuid.UUID) -> dict:
    rows = db.execute(
        select(TenantMember, User).join(User, User.id == TenantMember.user_id)
        .where(TenantMember.tenant_id == tenant_id).order_by(TenantMember.is_owner.desc(), User.full_name)
    ).all()
    invites = db.execute(select(UserInvitation).where(UserInvitation.tenant_id == tenant_id, UserInvitation.status == "pending")
                         .order_by(UserInvitation.created_at.desc())).scalars().all()
    members = []
    for m, u in rows:
        key, label = role_label(db, m)
        members.append({"id": str(m.id), "user_id": str(u.id), "name": u.full_name, "email": u.email, "role": key, "role_label": label,
                        "is_owner": m.is_owner, "status": m.status, "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                        "joined_at": m.created_at.isoformat()})
    pending = []
    for i in invites:
        label = perms.SYSTEM_ROLES[i.system_role]["label"] if i.system_role else (db.get(Role, i.custom_role_id).name if i.custom_role_id and db.get(Role, i.custom_role_id) else "Custom role")
        pending.append({"id": str(i.id), "email": i.email, "name": i.full_name, "role_label": label,
                        "expires_at": i.expires_at.isoformat(), "created_at": i.created_at.isoformat()})
    return {"members": members, "invitations": pending}


def invite(
    db: Session, *, tenant: Tenant, inviter: User, ent: licensing.Entitlements, email: str, full_name: str | None,
    role: str, meta: RequestMeta,
) -> UserInvitation:
    email_n = normalize_email(email)
    sys_role, custom_id = _parse_role(db, tenant.id, role)
    existing = db.execute(
        select(TenantMember).join(User, User.id == TenantMember.user_id)
        .where(TenantMember.tenant_id == tenant.id, func.lower(User.email) == email_n)
    ).scalar_one_or_none()
    if existing is not None:
        raise Conflict("This person is already a member of your business.", fields={"email": "Already a member."})
    if db.execute(select(UserInvitation.id).where(UserInvitation.tenant_id == tenant.id, UserInvitation.status == "pending",
                                                  func.lower(UserInvitation.email) == email_n)).first():
        raise Conflict("An invitation is already pending for this email.", fields={"email": "Invitation already sent."})
    usage = licensing.usage(db, tenant.id)
    licensing.require_capacity(ent, "limit.users", usage["users_total"], 1)  # SERVER-SIDE user limit

    token = f"{tenant.id.hex}.{new_token()}"  # tenant id lets accept() set RLS context before looking the row up
    inv = UserInvitation(tenant_id=tenant.id, email=email_n, full_name=(full_name or "").strip() or None, system_role=sys_role,
                         custom_role_id=custom_id, token_hash=sha256_hex(token), invited_by=inviter.id,
                         expires_at=utcnow() + timedelta(days=INVITE_DAYS))
    db.add(inv)
    db.flush()
    label = perms.SYSTEM_ROLES[sys_role]["label"] if sys_role else db.get(Role, custom_id).name
    queue_email(db, to=email_n, template_key="user_invitation", tenant_id=tenant.id, variables={
        "inviter": inviter.full_name, "company": tenant.name, "role": label, "days": INVITE_DAYS,
        "link": f"{settings.app_base_url}/accept-invite?token={token}"})
    audit.append(db, actor=Actor("user", inviter.id, inviter.email), action="user.invited", tenant_id=tenant.id,
                 entity_type="invitation", entity_id=inv.id, meta=meta, summary={"email": email_n, "role": role})
    return inv


def revoke_invitation(db: Session, *, tenant_id: uuid.UUID, invitation_id: uuid.UUID, actor: Actor, meta: RequestMeta) -> None:
    inv = db.get(UserInvitation, invitation_id)
    if inv is None or inv.tenant_id != tenant_id or inv.status != "pending":
        raise NotFound("Invitation not found.")
    inv.status = "revoked"
    audit.append(db, actor=actor, action="user.invitation_revoked", tenant_id=tenant_id, entity_type="invitation",
                 entity_id=inv.id, meta=meta, summary={"email": inv.email})


def accept_invitation(db: Session, user: User, session: UserSession, token: str, meta: RequestMeta) -> dict:
    try:
        tenant_hex = token.split(".", 1)[0]
        tenant_id = uuid.UUID(hex=tenant_hex)
    except (ValueError, IndexError) as exc:
        raise ValidationFailed("This invitation link is not valid.", code="invalid_token") from exc
    set_context(db, user_id=user.id, tenant_id=tenant_id)
    inv = db.execute(select(UserInvitation).where(UserInvitation.token_hash == sha256_hex(token))).scalar_one_or_none()
    set_context(db, user_id=user.id)  # drop the tenant context until the invitation is validated
    if inv is None or inv.status != "pending" or inv.expires_at <= utcnow():
        raise ValidationFailed("This invitation is invalid, expired or was withdrawn. Ask for a new one.", code="invalid_token")
    if inv.email.lower() != user.email.lower():
        raise Forbidden("This invitation was sent to a different email address. Sign in with that address.", code="invitation_email_mismatch")
    set_context(db, user_id=user.id, tenant_id=tenant_id)
    if db.execute(select(TenantMember.id).where(TenantMember.tenant_id == tenant_id, TenantMember.user_id == user.id)).first():
        raise Conflict("You are already a member of this business.")
    db.add(TenantMember(tenant_id=tenant_id, user_id=user.id, system_role=inv.system_role, custom_role_id=inv.custom_role_id, status="active"))
    first_company = None
    for c in db.execute(select(Company).where(Company.tenant_id == tenant_id, Company.status == "active")
                        .order_by(Company.is_primary.desc(), Company.created_at)).scalars():
        db.add(CompanyUser(tenant_id=tenant_id, company_id=c.id, user_id=user.id, all_branches=True))
        first_company = first_company or c
    inv.status, inv.accepted_at = "accepted", utcnow()
    session.active_tenant_id = tenant_id
    session.active_company_id = first_company.id if first_company else None
    db.flush()
    audit.append(db, actor=Actor("user", user.id, user.email), action="user.invitation_accepted", tenant_id=tenant_id,
                 entity_type="user", entity_id=user.id, meta=meta, summary={"role": inv.system_role or f"custom:{inv.custom_role_id}"})
    return {"tenant_id": str(tenant_id)}


def update_member(
    db: Session, *, tenant: Tenant, ent: licensing.Entitlements, actor_user: User, member_id: uuid.UUID, role: str | None,
    status: str | None, meta: RequestMeta,
) -> TenantMember:
    m = db.get(TenantMember, member_id)
    if m is None or m.tenant_id != tenant.id:
        raise NotFound("User not found.")
    if m.is_owner:
        raise Forbidden("The owner's role and access cannot be changed here.", code="owner_protected")
    if m.user_id == actor_user.id:
        raise Forbidden("You cannot change your own role or access.", code="self_change")
    before = {"role": m.system_role or f"custom:{m.custom_role_id}", "status": m.status}
    if role is not None:
        m.system_role, m.custom_role_id = _parse_role(db, tenant.id, role)
    if status is not None:
        if status not in ("active", "disabled"):
            raise ValidationFailed(fields={"status": "Use active or disabled."})
        if status == "active" and m.status != "active":
            licensing.require_capacity(ent, "limit.users", licensing.usage(db, tenant.id)["users_total"], 1)
        m.status = status
    db.flush()
    after = {"role": m.system_role or f"custom:{m.custom_role_id}", "status": m.status}
    audit.append(db, actor=Actor("user", actor_user.id, actor_user.email), action="user.updated", tenant_id=tenant.id,
                 entity_type="member", entity_id=m.id, meta=meta, summary={"before": before, "after": after})
    return m


# ----------------------------------------------------------------------------------------------- custom roles
def list_roles(db: Session, tenant_id: uuid.UUID) -> dict:
    system = [{"key": k, "label": v["label"], "description": v["description"], "system": True,
               "permissions": sorted(perms.system_role_permissions(k)) if k != "owner" else ["*"]} for k, v in perms.SYSTEM_ROLES.items() if not v.get("hidden")]
    custom = []
    for r in db.execute(select(Role).where(Role.tenant_id == tenant_id).order_by(Role.name)).scalars():
        p = sorted(db.execute(select(RolePermission.permission).where(RolePermission.role_id == r.id)).scalars())
        n = db.execute(select(func.count()).select_from(TenantMember).where(TenantMember.custom_role_id == r.id)).scalar_one()
        custom.append({"key": f"custom:{r.id}", "id": str(r.id), "label": r.name, "description": r.description, "system": False,
                       "permissions": p, "members": n})
    return {"roles": system + custom}


def save_role(db: Session, *, tenant_id: uuid.UUID, role_id: uuid.UUID | None, name: str, description: str | None,
              permissions: list[str], actor: Actor, meta: RequestMeta) -> Role:
    name = " ".join(name.split())
    if len(name) < 2:
        raise ValidationFailed(fields={"name": "Enter a role name."})
    bad = perms.validate_permission_codes(permissions)
    if bad:
        raise ValidationFailed(fields={"permissions": f"Unknown permission: {bad[0]}"})
    clash = db.execute(select(Role.id).where(Role.tenant_id == tenant_id, func.lower(Role.name) == name.lower())).first()
    if role_id is None:
        if clash or name.lower() in {v["label"].lower() for v in perms.SYSTEM_ROLES.values()}:
            raise Conflict("A role with this name already exists.", fields={"name": "Already exists."})
        role = Role(tenant_id=tenant_id, name=name, description=description)
        db.add(role)
        db.flush()
        action = "role.created"
    else:
        role = db.get(Role, role_id)
        if role is None or role.tenant_id != tenant_id:
            raise NotFound("Role not found.")
        if clash and clash[0] != role.id:
            raise Conflict("A role with this name already exists.", fields={"name": "Already exists."})
        role.name, role.description = name, description
        for rp in db.execute(select(RolePermission).where(RolePermission.role_id == role.id)).scalars():
            db.delete(rp)
        db.flush()
        action = "role.updated"
    for p in sorted(set(permissions)):
        db.add(RolePermission(role_id=role.id, tenant_id=tenant_id, permission=p))
    db.flush()
    audit.append(db, actor=actor, action=action, tenant_id=tenant_id, entity_type="role", entity_id=role.id, meta=meta,
                 summary={"name": name, "permissions": sorted(set(permissions))})
    return role


def delete_role(db: Session, *, tenant_id: uuid.UUID, role_id: uuid.UUID, actor: Actor, meta: RequestMeta) -> None:
    role = db.get(Role, role_id)
    if role is None or role.tenant_id != tenant_id:
        raise NotFound("Role not found.")
    in_use = db.execute(select(func.count()).select_from(TenantMember).where(TenantMember.custom_role_id == role.id)).scalar_one()
    if in_use:
        raise Conflict(f"{in_use} user(s) still have this role. Move them to another role first.")
    invited = db.execute(select(func.count()).select_from(UserInvitation).where(UserInvitation.custom_role_id == role.id)).scalar_one()
    if invited:
        # invitations are part of the access history and are kept, so a role they reference cannot be removed
        raise Conflict(f"This role is referenced by {invited} invitation(s), including past ones, so it cannot be deleted. "
                       "Edit its permissions or rename it instead.")
    from app.services import recycle_bin
    rps = db.execute(select(RolePermission).where(RolePermission.role_id == role.id)).scalars().all()
    name = role.name
    recycle_bin.discard(db, actor=actor, tenant_id=tenant_id, company_id=None, entity_type="role", entity_id=role.id, label=name,
                        detail=f"{len(rps)} permission(s)", rows=[role, *rps])
    audit.append(db, actor=actor, action="role.deleted", tenant_id=tenant_id, entity_type="role", entity_id=role_id, meta=meta,
                 summary={"name": name, "recycle_bin": True})

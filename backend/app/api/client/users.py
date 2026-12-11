"""Users, invitations and roles (Settings -> Users & Roles)."""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, Field

from app.api.deps import ClientAuth, DbSession, Meta, TenantAuth, require_verified_user, tenant_ctx
from app.domain import permissions as perms
from app.services import members
from app.services.common import Actor
from app.services.email import deliver_pending
from app.services.workspace import workspace_summary

router = APIRouter(prefix="/app", tags=["client-users"])


def _actor(a: TenantAuth) -> Actor:
    return Actor("user", a.user.id, a.user.email)


class InviteIn(BaseModel):
    email: str = Field(max_length=320)
    full_name: str | None = Field(default=None, max_length=200)
    role: str = Field(max_length=80)


class MemberPatch(BaseModel):
    role: str | None = Field(default=None, max_length=80)
    status: str | None = Field(default=None, max_length=16)


class RoleIn(BaseModel):
    name: str = Field(max_length=80)
    description: str | None = Field(default=None, max_length=300)
    permissions: list[str] = Field(default_factory=list, max_length=400)


class AcceptIn(BaseModel):
    token: str = Field(max_length=200)


@router.get("/users")
def list_users(auth: Annotated[TenantAuth, Depends(tenant_ctx("users:view"))], db: DbSession) -> dict:
    return members.list_members(db, auth.tenant_id)


@router.post("/users/invite", status_code=201)
def invite(body: InviteIn, auth: Annotated[TenantAuth, Depends(tenant_ctx("users:create", write=True))], db: DbSession, bg: BackgroundTasks) -> dict:
    inv = members.invite(db, tenant=auth.tenant, inviter=auth.user, ent=auth.ent, email=body.email, full_name=body.full_name,
                         role=body.role, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"id": str(inv.id), "email": inv.email, "expires_at": inv.expires_at.isoformat()}


@router.patch("/users/{member_id}")
def update_user(member_id: uuid.UUID, body: MemberPatch, auth: Annotated[TenantAuth, Depends(tenant_ctx("users:edit", write=True))], db: DbSession) -> dict:
    m = members.update_member(db, tenant=auth.tenant, ent=auth.ent, actor_user=auth.user, member_id=member_id, role=body.role,
                              status=body.status, meta=auth.meta)
    return {"id": str(m.id), "status": m.status, "role": m.system_role or f"custom:{m.custom_role_id}"}


@router.delete("/users/invitations/{invitation_id}")
def revoke(invitation_id: uuid.UUID, auth: Annotated[TenantAuth, Depends(tenant_ctx("users:edit", write=True))], db: DbSession) -> dict:
    members.revoke_invitation(db, tenant_id=auth.tenant_id, invitation_id=invitation_id, actor=_actor(auth), meta=auth.meta)
    return {"revoked": True}


@router.post("/invitations/accept")
def accept(body: AcceptIn, auth: Annotated[ClientAuth, Depends(require_verified_user)], db: DbSession, meta: Meta) -> dict:
    members.accept_invitation(db, auth.user, auth.session, body.token, meta)
    return {"accepted": True, "context": workspace_summary(db, auth.user, auth.session)}


@router.get("/roles")
def roles(auth: Annotated[TenantAuth, Depends(tenant_ctx("users:view"))], db: DbSession) -> dict:
    return members.list_roles(db, auth.tenant_id)


@router.get("/permissions-catalogue")
def catalogue(auth: Annotated[TenantAuth, Depends(tenant_ctx("users:view"))]) -> dict:
    return {"resources": [{"key": k, "label": v} for k, v in perms.visible_resources().items()], "actions": perms.ACTIONS}


@router.post("/roles", status_code=201)
def create_role(body: RoleIn, auth: Annotated[TenantAuth, Depends(tenant_ctx("roles:create", write=True, feature="feature.custom_roles"))], db: DbSession) -> dict:
    r = members.save_role(db, tenant_id=auth.tenant_id, role_id=None, name=body.name, description=body.description,
                          permissions=body.permissions, actor=_actor(auth), meta=auth.meta)
    return {"id": str(r.id), "key": f"custom:{r.id}", "name": r.name}


@router.put("/roles/{role_id}")
def update_role(role_id: uuid.UUID, body: RoleIn, auth: Annotated[TenantAuth, Depends(tenant_ctx("roles:edit", write=True, feature="feature.custom_roles"))], db: DbSession) -> dict:
    r = members.save_role(db, tenant_id=auth.tenant_id, role_id=role_id, name=body.name, description=body.description,
                          permissions=body.permissions, actor=_actor(auth), meta=auth.meta)
    return {"id": str(r.id), "key": f"custom:{r.id}", "name": r.name}


@router.delete("/roles/{role_id}")
def delete_role(role_id: uuid.UUID, auth: Annotated[TenantAuth, Depends(tenant_ctx("roles:manage", write=True))], db: DbSession) -> dict:
    members.delete_role(db, tenant_id=auth.tenant_id, role_id=role_id, actor=_actor(auth), meta=auth.meta)
    return {"deleted": True}

"""Admin: dashboard, client directory/profile, account and subscription actions."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel, Field

from app.api.deps import AdminAuth, DbSession, admin_ctx
from app.core.errors import ValidationFailed
from app.models.subscriptions import License, Subscription
from app.services import admin_clients as svc
from app.services import licensing, subscriptions
from app.services.email import deliver_pending

router = APIRouter(prefix="/admin", tags=["admin-clients"])


def _sub_dict(sub: Subscription, lic: License) -> dict:
    iso = lambda d: d.isoformat() if d else None
    return {
        "subscription": {"id": str(sub.id), "status": sub.status, "source": sub.source, "starts_at": iso(sub.starts_at),
                         "expires_at": iso(sub.expires_at), "payment_status": sub.payment_status, "billing_interval": sub.billing_interval},
        "license": {"id": str(lic.id), "license_key": lic.license_key, "type": lic.type, "status": lic.status,
                    "starts_at": iso(lic.starts_at), "expires_at": iso(lic.expires_at)},
    }


@router.get("/dashboard")
def dashboard(auth: Annotated[AdminAuth, Depends(admin_ctx("analytics.read"))], db: DbSession) -> dict:
    return svc.dashboard_stats(db)


@router.get("/clients")
def clients(
    auth: Annotated[AdminAuth, Depends(admin_ctx("clients.read"))], db: DbSession,
    q: str | None = Query(None, max_length=100), status: str | None = None, plan_id: uuid.UUID | None = None,
    industry: str | None = None, registered_from: date | None = None, registered_to: date | None = None,
    sort: str = "created_desc", page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
) -> dict:
    to_dt = lambda d, end=False: datetime(d.year, d.month, d.day, tzinfo=timezone.utc) if d else None
    rt = to_dt(registered_to)
    if rt:
        from datetime import timedelta
        rt = rt + timedelta(days=1)  # inclusive end date
    return svc.list_clients(db, search=q, status=status, plan_id=plan_id, industry=industry, registered_from=to_dt(registered_from),
                            registered_to=rt, sort=sort, page=page, page_size=page_size)


@router.get("/clients/{tenant_id}")
def client(tenant_id: uuid.UUID, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.read"))], db: DbSession) -> dict:
    return svc.client_detail(db, tenant_id)


class ReasonIn(BaseModel):
    reason: str = Field(default="", max_length=1000)


class NoteIn(BaseModel):
    note: str = Field(max_length=4000)


class NotifyIn(BaseModel):
    subject: str = Field(max_length=200)
    message: str = Field(max_length=4000)


@router.post("/clients/{tenant_id}/approve")
def approve(tenant_id: uuid.UUID, body: ReasonIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.approve"))], db: DbSession, bg: BackgroundTasks) -> dict:
    t = subscriptions.approve_pending(db, admin=auth.admin, tenant_id=tenant_id, approve=True, reason=body.reason, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"approval_status": t.approval_status}


@router.post("/clients/{tenant_id}/reject")
def reject(tenant_id: uuid.UUID, body: ReasonIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.approve"))], db: DbSession, bg: BackgroundTasks) -> dict:
    t = subscriptions.approve_pending(db, admin=auth.admin, tenant_id=tenant_id, approve=False, reason=body.reason, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"approval_status": t.approval_status}


@router.post("/clients/{tenant_id}/suspend")
def suspend(tenant_id: uuid.UUID, body: ReasonIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.suspend"))], db: DbSession, bg: BackgroundTasks) -> dict:
    t = svc.suspend_client(db, admin=auth.admin, tenant_id=tenant_id, reason=body.reason, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"status": t.status}


@router.post("/clients/{tenant_id}/reactivate")
def reactivate(tenant_id: uuid.UUID, body: ReasonIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.suspend"))], db: DbSession, bg: BackgroundTasks) -> dict:
    t = svc.reactivate_client(db, admin=auth.admin, tenant_id=tenant_id, reason=body.reason, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"status": t.status}


@router.post("/clients/{tenant_id}/notes", status_code=201)
def add_note(tenant_id: uuid.UUID, body: NoteIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.write"))], db: DbSession) -> dict:
    n = svc.add_note(db, admin=auth.admin, tenant_id=tenant_id, note=body.note, meta=auth.meta)
    return {"id": str(n.id)}


@router.post("/clients/{tenant_id}/notify", status_code=202)
def notify(tenant_id: uuid.UUID, body: NotifyIn, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.write"))], db: DbSession, bg: BackgroundTasks) -> dict:
    svc.send_notification(db, admin=auth.admin, tenant_id=tenant_id, subject=body.subject, message=body.message, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"queued": True}


@router.post("/clients/{tenant_id}/reset-password-email", status_code=202)
def reset_password_email(tenant_id: uuid.UUID, auth: Annotated[AdminAuth, Depends(admin_ctx("clients.reset_password"))], db: DbSession, bg: BackgroundTasks) -> dict:
    svc.send_password_reset(db, admin=auth.admin, tenant_id=tenant_id, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {"queued": True}


# ----------------------------------------------------------------------------------------------- subscriptions
class GrantFreeIn(BaseModel):
    plan_id: uuid.UUID | None = None
    duration: str = Field(max_length=12)
    custom_days: int | None = Field(default=None, ge=1, le=36500)
    expires_on: date | None = None
    starts_on: date | None = None
    reason: str = Field(max_length=2000)
    custom_entitlements: dict[str, Any] | None = None


@router.post("/clients/{tenant_id}/subscription/grant-free", status_code=201)
def grant_free(tenant_id: uuid.UUID, body: GrantFreeIn, auth: Annotated[AdminAuth, Depends(admin_ctx("subscriptions.grant_free"))],
               db: DbSession, bg: BackgroundTasks) -> dict:
    sub, lic, grant = subscriptions.grant_free_access(
        db, admin=auth.admin, tenant_id=tenant_id, plan_id=body.plan_id, duration=body.duration, reason=body.reason,
        starts_on=body.starts_on, custom_days=body.custom_days, expires_on=body.expires_on,
        custom_entitlements=body.custom_entitlements, meta=auth.meta)
    bg.add_task(deliver_pending)
    return {**_sub_dict(sub, lic), "grant_id": str(grant.id), "access": licensing.evaluate(db, tenant_id).to_dict()}


class ExtendIn(BaseModel):
    days: int | None = Field(default=None, ge=1, le=36500)
    until: date | None = None
    reason: str = Field(max_length=2000)


@router.post("/clients/{tenant_id}/subscription/extend")
def extend(tenant_id: uuid.UUID, body: ExtendIn, auth: Annotated[AdminAuth, Depends(admin_ctx("subscriptions.manage"))], db: DbSession) -> dict:
    sub, lic = subscriptions.extend(db, admin=auth.admin, tenant_id=tenant_id, reason=body.reason, days=body.days, until=body.until, meta=auth.meta)
    return {**_sub_dict(sub, lic), "access": licensing.evaluate(db, tenant_id).to_dict()}


class ChangePlanIn(BaseModel):
    plan_id: uuid.UUID
    reason: str = Field(max_length=2000)


@router.post("/clients/{tenant_id}/subscription/change-plan")
def change_plan(tenant_id: uuid.UUID, body: ChangePlanIn, auth: Annotated[AdminAuth, Depends(admin_ctx("subscriptions.manage"))], db: DbSession) -> dict:
    sub, lic = subscriptions.change_plan(db, admin=auth.admin, tenant_id=tenant_id, plan_id=body.plan_id, reason=body.reason, meta=auth.meta)
    return {**_sub_dict(sub, lic), "access": licensing.evaluate(db, tenant_id).to_dict()}


class StatusActionIn(BaseModel):
    reason: str = Field(max_length=2000)


def _status_route(action: str):
    def handler(tenant_id: uuid.UUID, body: StatusActionIn, auth: Annotated[AdminAuth, Depends(admin_ctx("subscriptions.manage"))], db: DbSession) -> dict:
        sub, lic = subscriptions.set_status(db, admin=auth.admin, tenant_id=tenant_id, action=action, reason=body.reason, meta=auth.meta)
        return {**_sub_dict(sub, lic), "access": licensing.evaluate(db, tenant_id).to_dict()}

    handler.__name__ = f"subscription_{action}"
    return handler


for _action in ("suspend", "reactivate", "cancel", "terminate"):
    router.add_api_route(f"/clients/{{tenant_id}}/subscription/{_action}", _status_route(_action), methods=["POST"])


class LimitsIn(BaseModel):
    changes: dict[str, Any]
    reason: str = Field(max_length=2000)


@router.post("/clients/{tenant_id}/subscription/limits")
def limits(tenant_id: uuid.UUID, body: LimitsIn, auth: Annotated[AdminAuth, Depends(admin_ctx("subscriptions.manage"))], db: DbSession) -> dict:
    if not body.changes:
        raise ValidationFailed(fields={"changes": "Nothing to change."})
    subscriptions.modify_entitlements(db, admin=auth.admin, tenant_id=tenant_id, changes=body.changes, reason=body.reason, meta=auth.meta)
    return {"access": licensing.evaluate(db, tenant_id).to_dict(), "entitlements": subscriptions.read_entitlement_values(
        db, licensing.evaluate(db, tenant_id).license_id)}

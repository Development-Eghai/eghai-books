"""Onboarding wizard endpoints (steps 2-6). Step 1 (account) is `POST /auth/register`."""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Body, Depends

from app.api.deps import ClientAuth, DbSession, Meta, require_user, require_verified_user
from app.services import onboarding
from app.services.email import deliver_pending
from app.services.workspace import workspace_summary

router = APIRouter(prefix="/onboarding", tags=["onboarding"])


@router.get("")
def get_state(auth: Annotated[ClientAuth, Depends(require_user)], db: DbSession) -> dict:
    return onboarding.state(db, auth.user)


@router.put("/steps/{step}")
def save_step(step: str, auth: Annotated[ClientAuth, Depends(require_user)], db: DbSession, payload: Annotated[dict[str, Any], Body()]) -> dict:
    return onboarding.save_step(db, auth.user, step, payload)


@router.post("/complete", status_code=201)
def complete(auth: Annotated[ClientAuth, Depends(require_verified_user)], db: DbSession, meta: Meta, bg: BackgroundTasks) -> dict:
    summary = onboarding.provision_workspace(db, auth.user, auth.session, meta)
    bg.add_task(deliver_pending)
    return {"workspace": summary, "context": workspace_summary(db, auth.user, auth.session)}

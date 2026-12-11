"""Settings -> API keys: create, list and revoke the keys other programs use to call the public API (/api/public/v1).

Managing keys needs `company:edit` (owners and administrators). Creating one also needs a writable licence and a plan
with API access; revoking is always allowed, so a key can be switched off even after the plan or licence has changed.
"""
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.deps import DbSession, TenantAuth, tenant_ctx
from app.core.errors import NotFound
from app.api import public_v1
from app.services import api_keys
from app.services.common import Actor

router = APIRouter(prefix="/app/api-keys", tags=["api keys"])
FEATURE = "feature.api_access"


class ApiKeyIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    scope: Literal["read", "read_write"] = "read"
    expires_in_days: Literal[30, 90, 365] | None = None


def _actor(a: TenantAuth) -> Actor:
    return Actor("user", a.user.id, a.user.email)


@router.get("")
def list_keys(a: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", allow_restricted=True))], db: DbSession) -> dict:
    return {"items": api_keys.list_keys(db, a.tenant_id), "available": bool(a.ent.features.get(FEATURE)),
            "rate_limit_per_minute": public_v1.RATE_PER_MINUTE}


@router.post("", status_code=201)
def create_key(body: ApiKeyIn, a: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", write=True, feature=FEATURE))], db: DbSession) -> dict:
    if a.company is None:
        raise NotFound("Choose a company first: a key works with one company.")
    return api_keys.create_key(db, actor=_actor(a), company=a.company, user_id=a.user.id, name=body.name, scope=body.scope,
                               expires_in_days=body.expires_in_days, meta=a.meta)


@router.post("/{key_id}/revoke")
def revoke_key(key_id: uuid.UUID, a: Annotated[TenantAuth, Depends(tenant_ctx("company:edit", allow_restricted=True))], db: DbSession) -> dict:
    return api_keys.revoke_key(db, actor=_actor(a), tenant_id=a.tenant_id, key_id=key_id, meta=a.meta)

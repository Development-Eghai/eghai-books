"""The business's own logo: upload (checked by its file signature, not its name), read, remove. Audit-logged."""
from __future__ import annotations

import base64
import binascii

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFound, ValidationFailed
from app.models.tenancy import Company, CompanyLogo
from app.services import audit
from app.services.common import Actor, RequestMeta

MAX_BYTES = 300 * 1024
_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
)


def _sniff(data: bytes) -> str | None:
    for sig, mime in _SIGNATURES:
        if data.startswith(sig):
            return mime
    if len(data) > 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def get(db: Session, company: Company) -> CompanyLogo | None:
    return db.execute(select(CompanyLogo).where(CompanyLogo.company_id == company.id)).scalar_one_or_none()


def version(db: Session, company: Company) -> str | None:
    """A cache-busting token for the logo URL, or None when there is no logo."""
    ts = db.execute(select(CompanyLogo.updated_at).where(CompanyLogo.company_id == company.id)).scalar_one_or_none()
    return str(int(ts.timestamp())) if ts else None


def put(db: Session, *, actor: Actor, company: Company, data_b64: str, meta: RequestMeta | None) -> dict:
    raw = data_b64.split(",", 1)[1] if data_b64.startswith("data:") else data_b64
    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        raise ValidationFailed(fields={"logo": "The file could not be read. Choose a PNG, JPG or WebP image."}) from None
    if not data:
        raise ValidationFailed(fields={"logo": "The file is empty."})
    if len(data) > MAX_BYTES:
        raise ValidationFailed(fields={"logo": f"The logo is {len(data) // 1024} KB; it must be 300 KB or smaller."})
    mime = _sniff(data)
    if mime is None:
        raise ValidationFailed(fields={"logo": "Only PNG, JPG and WebP images can be used as a logo."})
    row = get(db, company)
    if row is None:
        row = CompanyLogo(company_id=company.id, tenant_id=company.tenant_id, mime=mime, data=data)
        db.add(row)
    else:
        row.mime, row.data = mime, data
    db.flush()
    db.refresh(row)
    audit.append(db, actor=actor, action="company.logo_updated", tenant_id=company.tenant_id, entity_type="company", entity_id=company.id,
                 meta=meta, summary={"type": mime, "bytes": len(data)})
    return {"logo_version": version(db, company)}


def remove(db: Session, *, actor: Actor, company: Company, meta: RequestMeta | None) -> None:
    row = get(db, company)
    if row is None:
        raise NotFound("There is no logo to remove.")
    db.delete(row)
    db.flush()
    audit.append(db, actor=actor, action="company.logo_removed", tenant_id=company.tenant_id, entity_type="company", entity_id=company.id,
                 meta=meta, summary={})

"""Typed access to `system_settings` (admin-configurable platform behaviour)."""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models.ops import SystemSetting

DEFAULTS: dict[str, Any] = {
    "expiry_policy": "read_only",          # read_only | block_all
    "require_account_approval": False,
    "default_trial_days": 14,
    "default_grace_days": 7,
    "retention_days_after_closure": 90,
}
ALLOWED = {
    "expiry_policy": {"read_only", "block_all"},
}


def get(db: Session, key: str) -> Any:
    row = db.get(SystemSetting, key)
    return row.value if row is not None else DEFAULTS.get(key)


def set_value(db: Session, key: str, value: Any, admin_id: uuid.UUID | None = None) -> None:
    if key not in DEFAULTS:
        raise ValueError(f"Unknown setting {key}")
    if key in ALLOWED and value not in ALLOWED[key]:
        raise ValueError(f"Invalid value for {key}")
    row = db.get(SystemSetting, key)
    if row is None:
        db.add(SystemSetting(key=key, value=value, updated_by=admin_id))
    else:
        row.value, row.updated_by = value, admin_id
    db.flush()


def all_settings(db: Session) -> dict[str, Any]:
    out = dict(DEFAULTS)
    for row in db.query(SystemSetting).all():
        out[row.key] = row.value
    return out

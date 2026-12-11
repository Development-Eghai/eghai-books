"""Database engine, sessions and the Row-Level-Security context.

Every request runs in ONE transaction. Tenant isolation is enforced by PostgreSQL RLS policies that read three
transaction-local settings which this module applies (`app.user_id`, `app.tenant_id`, `app.scope`).
The runtime role must NOT be a superuser, the table owner, or BYPASSRLS (see docs/DEPLOYMENT.md).
"""
from __future__ import annotations

import contextlib
import uuid
from collections.abc import Iterator
from dataclasses import dataclass

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings

engine: Engine = create_engine(
    settings.database_url,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
    pool_recycle=1800,
)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=True)

_APPLY_SQL = text(
    "SELECT set_config('app.user_id', :u, true), set_config('app.tenant_id', :t, true), "
    "set_config('app.scope', :s, true)"
)


@dataclass(frozen=True)
class RlsContext:
    user_id: uuid.UUID | None = None
    tenant_id: uuid.UUID | None = None
    platform: bool = False

    def params(self) -> dict[str, str]:
        return {
            "u": str(self.user_id) if self.user_id else "",
            "t": str(self.tenant_id) if self.tenant_id else "",
            "s": "platform" if self.platform else "",
        }


def _apply(session: Session, connection=None) -> None:
    ctx: RlsContext = session.info.get("rls") or RlsContext()
    if connection is not None:
        connection.execute(_APPLY_SQL, ctx.params())
    else:
        session.execute(_APPLY_SQL, ctx.params())


@event.listens_for(Session, "after_begin")
def _reapply_context(session: Session, transaction, connection) -> None:  # pragma: no cover - exercised by tests
    # Runs every time a new transaction starts (including after commit()), so context can never be silently lost.
    ctx: RlsContext = session.info.get("rls") or RlsContext()
    connection.execute(_APPLY_SQL, ctx.params())


def set_context(
    session: Session,
    *,
    user_id: uuid.UUID | None = None,
    tenant_id: uuid.UUID | None = None,
    platform: bool = False,
) -> None:
    """Set the RLS context for this session and apply it to the transaction already in progress."""
    session.info["rls"] = RlsContext(user_id=user_id, tenant_id=tenant_id, platform=platform)
    _apply(session)


def get_context(session: Session) -> RlsContext:
    return session.info.get("rls") or RlsContext()


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session + one transaction per request.

    Use as `Depends(get_db, scope="function")` so the commit (or rollback) happens before the response is sent;
    a failed commit therefore becomes an error response instead of a silently lost write.
    """
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


@contextlib.contextmanager
def session_scope(
    *, user_id: uuid.UUID | None = None, tenant_id: uuid.UUID | None = None, platform: bool = False
) -> Iterator[Session]:
    """An independent transaction (jobs, CLI, 'autonomous' writes such as failed-login records)."""
    db = SessionLocal()
    try:
        db.info["rls"] = RlsContext(user_id=user_id, tenant_id=tenant_id, platform=platform)
        yield db
        db.commit()
    except BaseException:
        db.rollback()
        raise
    finally:
        db.close()


def system_scope(**kw) -> contextlib.AbstractContextManager[Session]:
    """Trusted internal operation (jobs, webhooks, provisioning) running with platform scope."""
    return session_scope(platform=True, **kw)


def check_database_role() -> dict[str, bool | str]:
    """Used by the readiness probe: the runtime role must be unable to bypass RLS."""
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT current_user::text, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user")
        ).one()
    return {"user": row[0], "superuser": bool(row[1]), "bypassrls": bool(row[2])}

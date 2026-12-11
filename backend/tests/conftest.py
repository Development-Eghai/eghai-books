"""Test harness.

* Runs against a REAL PostgreSQL test database (RLS, constraints and triggers are part of the contract).
* The schema is built by running the actual Alembic migrations as the owner role.
* The application connects as `eghai_app` (no BYPASSRLS), exactly like production.
* Refuses to run unless the database name ends with `_test`.
"""
from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest
from dotenv import dotenv_values

_ENV = dotenv_values(Path(__file__).resolve().parents[1] / ".env")
_TEST_APP = os.environ.get("TEST_DATABASE_URL") or _ENV.get("TEST_DATABASE_URL")
_TEST_MIG = os.environ.get("TEST_MIGRATION_DATABASE_URL") or _ENV.get("TEST_MIGRATION_DATABASE_URL")
if not _TEST_APP or not _TEST_MIG:
    pytest.exit("TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL must be set (see backend/.env.example)", returncode=2)
if not _TEST_APP.rsplit("/", 1)[-1].split("?")[0].endswith("_test"):
    pytest.exit("Refusing to run: the test database name must end with '_test'.", returncode=2)

# Must be set BEFORE the app (and its Settings) are imported.
os.environ.update({
    "APP_ENV": "development", "DATABASE_URL": _TEST_APP, "MIGRATION_DATABASE_URL": _TEST_MIG,
    "ALEMBIC_DATABASE_URL": _TEST_MIG, "EMAIL_BACKEND": "console", "SECRET_KEY": "test-secret-key-for-pytest-only-0123456789",
    "REGISTER_MAX_PER_IP_HOUR": "100000", "COOKIE_SECURE": "false", "ADMIN_REQUIRE_2FA": "false",
})

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session", autouse=True)
def _database():
    eng = create_engine(_TEST_MIG, isolation_level="AUTOCOMMIT")
    with eng.connect() as c:
        c.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
        c.execute(text("CREATE SCHEMA public"))
    eng.dispose()
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    command.upgrade(cfg, "head")
    yield


from tests.helpers import Api, bootstrap_plans  # noqa: E402


@pytest.fixture(scope="session")
def plans(_database):
    return bootstrap_plans()


@pytest.fixture()
def api():
    from app.main import app

    with Api(app) as a:
        yield a


@pytest.fixture()
def admin_api():
    from app.main import app

    with Api(app, admin=True) as a:
        yield a


@pytest.fixture()
def make_api():
    """Factory for additional independent clients (separate cookie jars): two tenants, a salesperson, an admin..."""
    from app.main import app

    made = []

    def factory(admin: bool = False) -> Api:
        a = Api(app, admin=admin)
        a.__enter__()
        made.append(a)
        return a

    yield factory
    for a in made:
        a.__exit__(None, None, None)


@pytest.fixture()
def unique_email():
    return lambda prefix="user": f"{prefix}.{uuid.uuid4().hex[:10]}@example.com"

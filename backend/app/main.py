"""eGhai Books API application."""
from __future__ import annotations

import logging
import re
import time
import uuid
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api import auth as auth_api
from app.api import onboarding as onboarding_api
from app.api import public as public_api
from app.api import public_v1 as public_v1_api
from app.api.admin import auth as admin_auth_api
from app.api.admin import catalog as admin_catalog_api
from app.api.admin import clients as admin_clients_api
from app.api.client import books as client_books_api
from app.api.client import developer as client_developer_api
from app.api.client import users as client_users_api
from app.api.client import workspace as client_workspace_api
from app.core.config import settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, request_id_var

log = logging.getLogger("eghai.request")
_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
_RID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging("DEBUG" if settings.is_development else "INFO")
    log.info("api_started", extra={"env": settings.app_env})
    yield


def create_app() -> FastAPI:
    docs = settings.is_development or settings.enable_api_docs
    app = FastAPI(
        title="eGhai Books API", version="0.1.0", lifespan=lifespan,
        description="Multi-tenant accounting, GST, billing and inventory platform by eGhai. See docs/API_SPECIFICATION.md.",
        docs_url="/api/docs" if docs else None, redoc_url=None, openapi_url="/api/openapi.json" if docs else None,
    )
    install_error_handlers(app)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id", "")
        rid = rid if _RID.match(rid) else uuid.uuid4().hex
        request.state.request_id = rid
        token = request_id_var.set(rid)
        started = time.perf_counter()

        # CSRF defence in depth: browsers always send Origin on cross-site unsafe requests.
        if request.method in _UNSAFE:
            origin = request.headers.get("origin")
            if not origin and request.headers.get("referer"):
                p = urlparse(request.headers["referer"])
                origin = f"{p.scheme}://{p.netloc}"
            if origin and origin.rstrip("/") not in settings.origins:
                request_id_var.reset(token)
                return JSONResponse({"error": {"code": "origin_not_allowed", "message": "This request was blocked for your safety.",
                                               "request_id": rid}}, status_code=403)
        try:
            response = await call_next(request)
        finally:
            elapsed = round((time.perf_counter() - started) * 1000, 1)
        response.headers["X-Request-ID"] = rid
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        if settings.cookie_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        log.info("request", extra={"method": request.method, "path": request.url.path, "status": response.status_code, "ms": elapsed})
        request_id_var.reset(token)
        return response

    v1 = "/api/v1"
    app.include_router(public_api.router, prefix=v1)
    app.include_router(public_api.health_router, prefix="/api")
    app.include_router(auth_api.router, prefix=v1)
    app.include_router(onboarding_api.router, prefix=v1)
    app.include_router(client_workspace_api.router, prefix=v1)
    app.include_router(client_users_api.router, prefix=v1)
    app.include_router(client_books_api.router, prefix=v1)
    app.include_router(admin_auth_api.router, prefix=v1)
    app.include_router(admin_clients_api.router, prefix=v1)
    app.include_router(admin_catalog_api.router, prefix=v1)
    app.include_router(client_developer_api.router, prefix=v1)
    app.include_router(public_v1_api.router, prefix="/api")   # public REST API for other programs (API-key auth)

    if settings.is_development:  # NEVER mounted in staging/production
        from app.api import dev as dev_api
        app.include_router(dev_api.router, prefix="/api")
    return app


app = create_app()

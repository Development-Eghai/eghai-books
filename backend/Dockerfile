# eGhai Books API / worker image. Same image runs the API, the worker (python -m app.cli run-jobs --loop 300)
# and one-shot migrations (alembic upgrade head). Tested with Python 3.11 (the version the test-suite runs on).
FROM python:3.11-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /srv/app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
COPY migrations ./migrations
COPY alembic.ini .

# unprivileged runtime user
RUN useradd --system --uid 10001 --no-create-home eghai
USER eghai

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health/live', timeout=4).status == 200 else 1)"

# --proxy-headers: the real client IP (rate limiting, audit) comes from Caddy's X-Forwarded-For. The API port must only
# be reachable from the reverse proxy (it is not published to the host in docker-compose.yml).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]

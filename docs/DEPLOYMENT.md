# eGhai Books — Deployment

## 1. Local development (Windows or Linux)

Prerequisites: Python 3.11+, Node 20+ (22 tested), PostgreSQL 15+ (17 tested).

```powershell
# 1. database (private cluster, does not touch any other Postgres on the machine)
.\scripts\dev-db.ps1 start            # first run initialises .dev\pgdata on port 54329 and creates roles/DBs
# 2. API
cd backend
python -m venv .venv ; .\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
copy .env.example .env                # then fill values (dev-db.ps1 writes a working .env if none exists)
.\.venv\Scripts\python.exe -m alembic upgrade head            # migrations as MIGRATION_DATABASE_URL
.\.venv\Scripts\python.exe -m app.cli seed-plans --activate   # example plans (placeholder prices)
.\.venv\Scripts\python.exe -m app.cli create-admin --email you@example.com --role super_admin   # prompts for password
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
# 3. Web
cd ..\web ; npm install ; npm run dev                         # http://localhost:3000  (/api proxied to :8000)
```

Development email: `EMAIL_BACKEND=console` writes mail to the log and `email_outbox`; in development only,
`GET /api/dev/outbox` lists it so you can copy verification OTPs/links.

## 2. Configuration (`backend/.env.example` is authoritative)

| Variable | Purpose |
|---|---|
| `APP_ENV` | `development` \| `staging` \| `production` (production enforces strict checks) |
| `SECRET_KEY` | ≥ 32 random chars; derives the TOTP-encryption key; startup fails in production if weak |
| `DATABASE_URL` | runtime connection as `eghai_app` |
| `MIGRATION_DATABASE_URL` | Alembic connection as `eghai_migrator` |
| `APP_BASE_URL` | public URL (links in emails), e.g. `https://books.eghai.in` |
| `EMAIL_BACKEND`, `SMTP_*`, `EMAIL_FROM` | mail delivery |
| `ADMIN_REQUIRE_2FA` | default `true` in production |
| `COOKIE_SECURE`, `COOKIE_DOMAIN` | cookie flags |
| `RAZORPAY_*` (P2), `STORAGE_*` (P2), `SENTRY_DSN` | integrations |

Secrets live only in the environment / secret manager, never in the repository or the image.

## 3. Production topology (Docker)

`docker-compose.yml` defines `db` (optional — prefer a managed Postgres), `api`, `worker`, `web`, `caddy`.
Caddy terminates TLS for `books.eghai.in` (automatic certificates), routes `/api/*` to `api` and everything else to
`web`. Run migrations as a one-shot job **before** starting a new `api` version:

```bash
docker compose run --rm api alembic upgrade head
docker compose up -d api worker web caddy
```

First production admin: `docker compose run --rm api python -m app.cli create-admin --email … --role super_admin`
(interactive password prompt, then enrol TOTP at first login).

## 4. Database roles in production

Create `eghai_migrator` (owner) and `eghai_app` (`NOSUPERUSER NOBYPASSRLS`) and set their passwords from the secret
manager. **Never run the API as a superuser or as the table owner** — it would silently disable RLS. The readiness
probe verifies `current_user` is not a superuser and `rolbypassrls` is false.

## 5. Backups (never mark "operational" unless the job runs)

* `deploy/backup.sh` / `deploy/backup.ps1`: `pg_dump -Fc` → encrypt (age/GPG) → upload to object storage →
  write a `backup_runs` record (P2+) → prune by retention (`BACKUP_RETENTION_DAYS`).
* Enable WAL archiving / PITR on the managed Postgres where available.
* **Restore drill** (documented, scheduled monthly): restore into a scratch database, run
  `python -m app.cli verify-audit` and row-count checks, record the result. A backup that has not been restored in a
  drill is not considered valid.

## 6. Scaling and operations

Stateless `api` and `web` containers scale horizontally; `worker` runs one or more replicas (jobs use
`FOR UPDATE SKIP LOCKED`). Use PgBouncer (transaction mode is compatible because RLS settings are
transaction-local) when connections grow. Large reports run as background jobs (P7).

## 7. Observability

JSON logs to stdout (collect with your platform), `/api/health/live|ready`, optional Sentry via `SENTRY_DSN`,
database metrics via `pg_stat_statements`. Alert on: failed backups, webhook failures, 5xx rate, expired-licence job
failures, audit-chain verification failures.

## 8. Release checklist

Migrations reviewed and applied to staging copy · tests green · `npm run build` green · env diff reviewed · backup taken
· rollback plan (previous image + forward-fix migration; migrations are written to be backward compatible for one
release) · smoke test (`/api/health/ready`, login, admin login).

## 9. Incident / breach outline

Contain (revoke sessions via `UPDATE user_sessions SET revoked_at=now()`, rotate `SECRET_KEY` and DB passwords) →
assess scope from audit logs → preserve evidence → notify affected customers and authorities as legally required →
post-incident review. Final procedure to be reviewed by eGhai's legal counsel.

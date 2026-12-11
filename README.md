# eGhai Books

Multi-tenant accounting, bookkeeping and GST billing SaaS by **eGhai | ஈகை**.
Domain: https://books.eghai.in · *"Complete Business Accounting. One Simple Platform."*

> **Status: the bookkeeping core is built and tested.** Sign-up, onboarding, multi-tenancy, subscriptions, licensing,
> admin-granted free access, the admin console, and the client books work end to end: customers, suppliers, items,
> GST sales invoices and purchase bills, credit/debit notes, receipts and payments with allocation, expenses, journals,
> bank reconciliation, financial years, stock (quantities moved by posted documents, opening stock, adjustments, nested stock groups, stock
> summary, item ledger, weighted-average closing stock in P&L and balance sheet), day book / ledger / trial balance / P&L /
> balance sheet, GST and HSN summaries, and a CSV data export. Double-entry integrity is enforced by the database itself. Verified: 300 backend tests,
> 32 browser tests (Chromium, production build), `tsc` and `next build` clean.
>
> **Not built, and not claimed:** warehouses, batches, serial numbers, barcodes, GST return filing, e-invoicing, e-way bills, reverse charge,
> exports/SEZ, cess, TCS/TDS, online payments (Razorpay), server-side PDF (invoices print from the browser). The Docker
> files and `deploy/backup.sh` have never been run, and SMTP delivery has not been run against a real mail server.
> `docs/IMPLEMENTATION_ROADMAP.md` is the authoritative list.

```
backend/   FastAPI + SQLAlchemy 2 + Alembic (Python 3.11)   — API, services, migrations, tests
web/       Next.js 16 + React 19 + Tailwind 4 (TypeScript)  — public site, client app (/app), admin console (/admin)
docs/      architecture, schema, API, security, testing, deployment, roadmap, frontend guide
deploy/    Caddyfile, DB init, backup script          scripts/   dev database + backup/restore drill
```

## Run it locally (Windows PowerShell; Linux/macOS: use your own Postgres and the same steps)

Prerequisites: Python 3.11+, Node 20+, PostgreSQL 15+ (17 tested). Docker is **not** required for development.

```powershell
# 1. Database - a private cluster on port 54329 (does not touch any other Postgres)
.\scripts\dev-db.ps1 start

# 2. API
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m alembic upgrade head                      # migrations (as eghai_migrator)
.\.venv\Scripts\python.exe -m app.cli seed-plans --activate             # example plans - PLACEHOLDER prices
.\.venv\Scripts\python.exe -m app.cli create-admin --email you@example.com --role super_admin   # asks for a password
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
#    API docs: http://127.0.0.1:8000/api/docs

# 3. Web (new terminal)
cd web
npm install
npm run dev                                                              # http://localhost:3000   (/api is proxied)
```

* Client app: http://localhost:3000/register → http://localhost:3000/app · Admin console: http://localhost:3000/admin
* Development email is written to the log and the `email_outbox` table; read verification codes at
  `GET http://localhost:3000/api/dev/outbox?to=<email>` (this route exists **only** when `APP_ENV=development`).
* Use `@example.com` test addresses (reserved TLDs such as `.test` are rejected by the email validator).

## Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest              # real PostgreSQL, real migrations, runs as the RLS-subject role
cd ..\web ; npm run typecheck ; npm run build
..\scripts\backup-restore-drill.ps1               # real dump -> restore -> row counts -> audit-chain verification
```

Browser tests (Playwright) drive the real UI against a **production** build - see `docs/TESTING_STRATEGY.md` section 3 for the
exact steps (start the API with `REGISTER_MAX_PER_IP_HOUR=500`, `NODE_ENV=production npx next start`, then `npx playwright test` in `e2e/`).

## Configuration and secrets
Everything comes from environment variables — see `backend/.env.example` (documented) and `deploy/.env.production.example`.
No secret is stored in the repository; `.env` files are gitignored. Credentials you must supply, by phase:
SMTP (Phase 1 for real email), Razorpay key/secret/webhook secret (Phase 2), object storage (Phase 2+),
optional Sentry DSN and GST Suvidha Provider credentials (Phase 5, only if e-invoice/e-way bill is wanted).

## Documents
`PRODUCT_REQUIREMENTS` · `ARCHITECTURE` · `DATABASE_SCHEMA` · `API_SPECIFICATION` (+ `openapi.json`) · `SECURITY` ·
`IMPLEMENTATION_ROADMAP` · `TESTING_STRATEGY` · `DEPLOYMENT` · `FRONTEND_GUIDE` — all under `docs/`.

## Brand
The official eGhai logo (`web/public/brand/eghai-logo.png`) is used exactly as supplied and is never recreated or altered.

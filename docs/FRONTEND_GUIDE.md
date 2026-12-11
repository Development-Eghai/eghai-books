# eGhai Books — Frontend Guide

Rules for everyone writing UI in `web/`. The backend is real and running; build against it, do not mock it.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · SWR · react-hook-form + zod · lucide-react.
**Next 16 differs from older versions.** Docs are bundled at `web/node_modules/next/dist/docs/` — read the relevant guide
before using an API you are not certain about. Facts you must respect:
* `params` / `searchParams` in pages and layouts are **Promises** (`await props.params`, or `use(params)` in client
  components). `PageProps<'/route'>` / `LayoutProps<'/route'>` helpers exist.
* `useSearchParams()` must be inside a `<Suspense>` boundary.
* `middleware` was renamed `proxy`; we do not use it — route guarding is done client-side by calling the API (the API
  is the real gatekeeper) .
* Client components need `"use client"` at the top.

## Brand and visual language (do not invent your own)
* Primary green `brand-600` (#287848, sampled from the official logo), charcoal text `ink`, neutral greys, white surfaces.
  Tokens live in `src/app/globals.css` (`bg-brand-600`, `text-ink`, `border-line`, `bg-canvas`, …).
* Fonts: **Montserrat** for headings (`font-display`, automatic on h1–h4), **Inter** for UI/data (`font-sans`).
  Use `className="num"` for tabular figures wherever money/quantities/dates are shown.
* Serious accounting software: dense, calm, no gradients, no emoji, no decorative animation, no stock "SaaS purple".
* **The logo**: only via `<Logo />` (`src/components/brand/logo.tsx`), which renders the supplied official PNG unmodified.
  Never recreate, recolour, crop or redraw it.
* Desktop-first but must work on tablet and phone (check 375px). Tables scroll horizontally inside `TableWrap`.

## Shared building blocks (owned by the foundation — do not edit; wrap or compose instead)
* `src/components/ui/button.tsx` — `Button`, `ButtonLink`, `Spinner`
* `src/components/ui/form.tsx` — `Input`, `Select`, `Textarea`, `Checkbox`, `RadioGroup`, `Field`
  (all accept `label`, `hint`, `error`, `required`; work with react-hook-form `register`)
* `src/components/ui/layout.tsx` — `Card`, `CardHeader`, `PageHeader`, `Badge`, `Alert`, `Stat`, `EmptyState`, `Skeleton`,
  `PageSpinner`, `Tabs`, `Modal`, `ConfirmDialog`, `TableWrap/Table/Th/Td`, `Pagination`, `DefList`, `useDebounced`
* `src/components/ui/toast.tsx` — `useToast()` → `.success/.error/.info`
* `src/lib/api.ts` — `get/post/put/patch/del`, `useApi(path, {admin?, params?})`, `ApiError`, `errorMessage`
* `src/lib/session.ts` — `useMe()`, `useAdmin()`, `can()`, `adminCan()`, `signOut()`, `adminSignOut()`, `clearApiCache()`
* `src/lib/types.ts` — `Me`, `Workspace`, `LicenseInfo`, `PublicPlan`, `OnboardingState`, `AdminInfo`, `Paged<T>`
* `src/lib/format.ts` — `money`, `date`, `dateTime`, `relativeDays`, `limit` (null ⇒ "Unlimited"), `megabytes`, `titleCase`

If you need a component the kit lacks, create it **inside your own directory**.

## Talking to the API
* Same-origin: call `/api/v1/...` (Next proxies to FastAPI on :8000). Use the helpers in `src/lib/api.ts`; they handle
  cookies and CSRF. Admin calls pass `{ admin: true }` (separate cookie + CSRF token).
* Errors: `ApiError` has `status`, stable `code`, human `message`, and `fields` (`{ fieldName: message }`) for 422s. Show
  `fields` next to inputs and `message` in an `Alert`/toast. **Never display raw exception text.**
* Money/quantities are **strings**. Format them with `money()`; never do arithmetic on them in the UI.
* Exact response shapes: read the router/service source (responses are plain dicts):
  `backend/app/api/**`, `backend/app/services/{workspace,licensing,dashboard,admin_clients}.py`. Interactive docs:
  http://127.0.0.1:8000/api/docs. Narrative contract: `docs/API_SPECIFICATION.md`.
* Licence/permission errors you must handle gracefully (stable `code`): `license_expired`, `feature_not_entitled`,
  `limit_reached`, `permission_denied`, `account_suspended`, `email_not_verified`, `csrf_failed`, `rate_limited`.
* The server derives licence state. The UI may *explain* it (banners) but must never decide access. Hiding a button for
  a missing permission is cosmetic — the server enforces it.

## Non-negotiable honesty rules (from the product brief)
1. No fake testimonials, customer counts/logos, ratings, awards, certifications, "trusted by", uptime numbers.
2. GSTIN checks are **"format and checksum check"** — never "verified" or "validated with GSTN".
3. Do not claim GST return filing, e-invoicing or e-way bill generation, bank connectivity, WhatsApp, or payments that
   do not exist. Features not built yet are shown as **"Coming soon"** — never as working.
4. No dummy data in production screens. Dashboards show real API data or an honest empty state. No fabricated numbers.
5. Every button must do something real (call the API, navigate, open a working dialog). No dead controls — if a feature
   is not available, don't render the control (or render it disabled with a clear reason).
6. Pricing comes from `GET /api/v1/public/plans` — never hard-code prices or limits in the UI.
7. Legal pages are drafts for eGhai's counsel: mark them "Draft — pending legal review" and never claim compliance
   certifications.

## Quality bar
* Every data screen has loading (skeleton/spinner), empty, and error states. Mutations show progress and a result.
* Forms: client-side validation for convenience (zod) **and** display of server `fields` errors; labels, hints with
  examples, `autoComplete` attributes, correct `inputMode` (numeric for PIN/OTP), disabled-while-submitting.
* Confirm before irreversible/destructive actions (`ConfirmDialog`).
* Accessibility: semantic headings, labelled controls, visible focus, keyboard operable, sufficient contrast,
  `aria-live` for async results, tables with `<th scope>`.
* Plain-language labels; explain accounting/GST terms in hints for first-time owners.
* Keep files focused (< ~400 lines); extract components. TypeScript strict, no `any` unless unavoidable.

## Environment, running and verifying (read carefully — the machine's C: drive is full)
* **Before ANY node/npm/npx command set temp + cache to D:** (PowerShell):
  `$env:TEMP="d:\eGhai-One\eGhai-Books\.dev\tmp"; $env:TMP=$env:TEMP; $env:npm_config_cache="d:\eGhai-One\eGhai-Books\.dev\npm-cache"`
* The API (:8000) and the Next dev server (:3000) are **already running** — do not start another copy and do not run
  `next build` (it would disturb the running dev server). Hot reload picks up your edits.
* Do not install npm packages. If you truly need one, say so in your report instead.
* Verify with: `cd web; npx tsc --noEmit` (must pass), then fetch your pages from http://localhost:3000/... (status 200,
  no error text in the HTML) and check `d:\eGhai-One\eGhai-Books\.dev\web.err` / `web.log` for compile errors.
  Exercise real flows against the API with `Invoke-RestMethod`/curl through http://localhost:3000/api/v1/... .
* Dev email: verification codes/links appear at `GET http://localhost:3000/api/dev/outbox?to=<email>` (dev only).
* Register test accounts freely (use `@example.com` addresses — other TLDs like `.test` are rejected). Password rule:
  ≥10 chars, 3 of 4 character classes, no name/email parts. Example: `Str0ng!Passw0rd#1`.
* Seeded plans exist (Free Trial, Starter, Professional, Business, Enterprise).
* A dev Super Admin exists. Credentials are in `d:\eGhai-One\eGhai-Books\.dev\admin.secret` (line 1 email, line 2
  password). Dev only; never copy them into source files.
* Only edit files inside the directories you own (stated in your task). Shared files are read-only for you.

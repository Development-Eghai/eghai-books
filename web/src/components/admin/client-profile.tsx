"use client";

import Link from "next/link";
import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Info } from "lucide-react";
import { Alert, Badge, Skeleton, Tabs } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { date, limit, relativeDays } from "@/lib/format";
import { adminCan } from "@/lib/session";
import { ClientActions } from "./client-actions";
import { ActivityTab, AuditTab, GrantsTab, LicencesTab, NotesTab, PaymentsTab, SubscriptionTab } from "./profile-subscription";
import { BusinessTab, GstTab, OverviewTab, UsersTab } from "./profile-overview";
import { LifetimeMark, StatusBadge } from "./status-badge";
import { expiryDate } from "./helpers";
import { ErrorState } from "./ui";
import { useAdminPerms } from "./use-runner";
import type { ClientDetail } from "./types";

const TAB_KEYS = ["overview", "business", "gst", "users", "subscription", "licences", "grants", "payments", "activity", "audit", "notes"] as const;
type TabKey = (typeof TAB_KEYS)[number];

export function ClientProfile({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useApi<ClientDetail>(`/admin/clients/${id}`, { admin: true });
  const { admin } = useAdminPerms();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const tabParam = sp.get("tab") as TabKey | null;
  const tab: TabKey = tabParam && (TAB_KEYS as readonly string[]).includes(tabParam) ? tabParam : "overview";
  const setTab = useCallback((t: TabKey) => router.replace(t === "overview" ? pathname : `${pathname}?tab=${t}`, { scroll: false }), [router, pathname]);
  const refresh = useCallback(() => { void mutate(); }, [mutate]);
  const permissions = admin?.permissions ?? [];

  if (error) {
    return (
      <div className="space-y-4">
        <Link href="/admin/clients" className="text-sm text-brand-700 hover:underline">← Back to clients</Link>
        <ErrorState error={error} onRetry={refresh} title={error.status === 404 ? "Client not found" : undefined} />
      </div>
    );
  }
  if (isLoading || !data) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading client">
        <Skeleton className="h-8 w-72" /><Skeleton className="h-5 w-96" /><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const d = data;
  const a = d.access;
  const userLimit = a.limits["limit.users"];

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1 text-sm text-muted">
        <Link href="/admin/clients" className="hover:text-ink hover:underline">Clients</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="truncate text-ink-soft">{d.tenant.name}</span>
      </nav>

      <header className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-semibold sm:text-2xl">{d.tenant.name}</h1>
            <span className="num rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink-soft ring-1 ring-inset ring-line">{d.tenant.client_code}</span>
          </div>
          <p className="mt-1 text-sm text-muted">
            Owner: <span className="text-ink-soft">{d.owner.name}</span> · <span className="break-all">{d.owner.email}</span>
            {d.owner.mobile && <> · {d.owner.mobile}</>}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge kind="account" value={d.tenant.status} />
            {d.tenant.approval_status !== "approved" && a.state !== "pending_approval" && a.state !== "rejected" && <StatusBadge kind="approval" value={d.tenant.approval_status} />}
            <StatusBadge kind="access" value={a.state} />
            <StatusBadge kind="access_level" value={a.access} />
            {a.plan_name && <Badge>Plan: {a.plan_name}</Badge>}
            {a.is_lifetime ? <LifetimeMark /> : a.license_type && <StatusBadge kind="license_type" value={a.license_type} prefix="Licence" />}
          </div>
        </div>
        <ClientActions detail={d} permissions={permissions} onChanged={refresh} />
      </header>

      <dl className="mb-4 grid grid-cols-2 gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 sm:grid-cols-4">
        <Fact label="Expiry" value={a.is_lifetime || !a.expires_at ? (a.subscription_id ? "Lifetime / no expiry" : "—") : expiryDate(a.expires_at)}
          hint={a.is_lifetime || !a.expires_at ? undefined : relativeDays(a.days_remaining)} tone={a.days_remaining !== null && a.days_remaining < 0 ? "danger" : a.days_remaining !== null && a.days_remaining <= 14 ? "warning" : undefined} />
        <Fact label="Users" value={`${d.usage.users_active} / ${a.license_id ? limit(userLimit) : "—"}`} hint={d.usage.users_pending ? `${d.usage.users_pending} invited` : undefined} />
        <Fact label="Licence key" value={a.license_key ? <span className="num font-mono text-[13px]">{a.license_key}</span> : "—"} hint={a.license_status ? `Licence ${a.license_status}` : undefined} />
        <Fact label="Last sign-in (owner)" value={d.owner.last_login_at ? date(d.owner.last_login_at, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) : "Never"} />
      </dl>

      <Alert tone="info" className="mb-4" title="Client accounting data is not visible to admins">
        <span className="flex items-start gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Admins cannot open a client&apos;s books and there is no impersonation: a client&apos;s accounting data stays private to that client.</span></span>
      </Alert>

      <Tabs<TabKey>
        value={tab} onChange={setTab} className="pb-px"
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "business", label: "Business" },
          { key: "gst", label: "GST", count: d.gst_registrations.length },
          { key: "users", label: "Users", count: d.users.length },
          { key: "subscription", label: "Subscription" },
          { key: "licences", label: "Licences", count: d.licenses.length },
          { key: "grants", label: "Grants", count: d.grants.length },
          { key: "payments", label: "Payments" },
          { key: "activity", label: "Activity" },
          { key: "audit", label: "Audit" },
          { key: "notes", label: "Notes", count: d.notes.length },
        ]}
      />
      <div role="tabpanel" className="pt-4">
        {tab === "overview" && <OverviewTab d={d} />}
        {tab === "business" && <BusinessTab d={d} />}
        {tab === "gst" && <GstTab d={d} />}
        {tab === "users" && <UsersTab d={d} />}
        {tab === "subscription" && <SubscriptionTab d={d} />}
        {tab === "licences" && <LicencesTab d={d} />}
        {tab === "grants" && <GrantsTab d={d} />}
        {tab === "payments" && <PaymentsTab />}
        {tab === "activity" && <ActivityTab d={d} />}
        {tab === "audit" && <AuditTab d={d} canOpenAudit={adminCan(permissions, "audit.read")} />}
        {tab === "notes" && <NotesTab d={d} permissions={permissions} onChanged={refresh} />}
      </div>
    </div>
  );
}

function Fact({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "danger" | "warning" }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="num mt-0.5 text-sm font-medium text-ink">{value}</dd>
      {hint && <p className={tone === "danger" ? "text-xs font-medium text-danger-700" : tone === "warning" ? "text-xs font-medium text-warn-600" : "text-xs text-muted"}>{hint}</p>}
    </div>
  );
}

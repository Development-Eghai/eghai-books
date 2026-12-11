"use client";

import Link from "next/link";
import { Alert, Card, CardHeader, PageHeader, Skeleton } from "@/components/ui/layout";
import { useApi } from "@/lib/api";
import { number } from "@/lib/format";
import { istDaysAgo } from "@/components/admin/helpers";
import { ErrorState, StatTile } from "@/components/admin/ui";
import { useAdminPerms } from "@/components/admin/use-runner";
import type { DashboardStats } from "@/components/admin/types";

export default function AdminDashboardPage() {
  const { admin, can, isLoading } = useAdminPerms();
  const allowed = can("analytics.read");
  const { data, error, mutate } = useApi<DashboardStats>(allowed ? "/admin/dashboard" : null, { admin: true });

  if (isLoading) return null;
  const greeting = admin ? `Signed in as ${admin.full_name} (${admin.role_label}).` : undefined;

  if (!allowed) {
    return (
      <>
        <PageHeader title="Welcome" description={greeting} />
        <Alert tone="info" title="Your role does not include dashboard figures">
          Use the menu to open the areas your role can work in.
          {can("clients.read") && <> Start with <Link href="/admin/clients" className="font-medium text-brand-700 hover:underline">Clients</Link>.</>}
        </Alert>
      </>
    );
  }

  const c = data?.clients;
  const tiles: { label: string; value: number | undefined; href: string; hint?: string; tone?: "danger" | "warning" }[] = [
    { label: "Registered clients", value: c?.registered, href: "/admin/clients", hint: "All businesses" },
    { label: "Active", value: c?.active, href: "/admin/clients?status=active", hint: "Full access right now" },
    { label: "On trial", value: c?.trial, href: "/admin/clients?status=trial" },
    { label: "Paid", value: c?.paid, href: "/admin/clients?status=paid", hint: "Paid or enterprise licences" },
    { label: "Free access", value: c?.free_approved, href: "/admin/clients?status=free", hint: c ? `${number(c.lifetime)} lifetime` : undefined },
    { label: "Expired", value: c?.expired, href: "/admin/clients?status=expired", tone: "danger" },
    { label: "In grace period", value: c?.grace, href: "/admin/clients?status=grace", tone: "warning" },
    { label: "Suspended", value: c?.suspended, href: "/admin/clients?status=suspended", tone: "danger" },
    { label: "Pending approval", value: c?.pending_approval, href: "/admin/clients?status=pending_approval", tone: "warning" },
    { label: "Setup incomplete", value: c?.setup_incomplete, href: "/admin/clients", hint: "Registered, workspace not finished" },
    { label: "New in 7 days", value: data?.new_registrations.last_7_days, href: `/admin/clients?registered_from=${istDaysAgo(7)}` },
    { label: "New in 30 days", value: data?.new_registrations.last_30_days, href: `/admin/clients?registered_from=${istDaysAgo(30)}` },
    { label: "Renewals due in 14 days", value: data?.renewals_due_14_days, href: "/admin/clients?status=active&sort=expiry", hint: "Licences ending soon", tone: "warning" },
  ];

  return (
    <>
      <PageHeader title="Dashboard" description={greeting} />
      {error && <div className="mb-4"><ErrorState error={error} onRetry={() => void mutate()} /></div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-live="polite">
        {tiles.map((t) =>
          t.value === undefined && !error ? (
            <Card key={t.label} className="!p-4"><Skeleton className="h-3 w-24" /><Skeleton className="mt-3 h-7 w-12" /></Card>
          ) : (
            <StatTile key={t.label} label={t.label} value={t.value === undefined ? "—" : number(t.value)} hint={t.hint} href={t.href} tone={t.value ? t.tone : undefined} />
          ),
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="How these numbers are counted" />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
            <li>Figures come straight from the server and are derived from each client&apos;s dates and statuses at request time.</li>
            <li>Active, trial, paid and free access count clients that have full access today; they can differ slightly from the filtered list.</li>
            <li>Setup incomplete has no list filter; open Clients and sort by newest.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}

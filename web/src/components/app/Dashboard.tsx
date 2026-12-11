"use client";

import Link from "next/link";
import { Alert, PageHeader, Skeleton, Stat } from "@/components/ui/layout";
import { number } from "@/lib/format";
import { useApi } from "@/lib/api";
import { currentFinancialYear, NoAccess } from "./helpers";
import { ErrorState } from "./errors";
import { BANNER_ALERT_CODES } from "./LicenseBanner";
import { BankAndCash, FinancialOverview, OverdueAlert, RecentInvoices } from "./FinancialOverview";
import { LicenseSummary } from "./LicenseSummary";
import { QuickActions } from "./QuickActions";
import { SetupChecklist } from "./SetupChecklist";
import type { DashboardData } from "./types";
import { useWorkspace } from "./workspace";

const COUNT_TILES: { key: keyof DashboardData["counts"]; label: string; href?: string }[] = [
  { key: "users", label: "Users", href: "/app/settings/users" },
  { key: "companies", label: "Companies", href: "/app/companies" },
  { key: "branches", label: "Branches", href: "/app/branches" },
  { key: "gst_registrations", label: "GST registrations", href: "/app/settings/gst" },
  { key: "ledgers", label: "Ledgers" },
  { key: "voucher_types", label: "Voucher types" },
];

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <Skeleton className="h-72" />
      <Skeleton className="h-32" />
      <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
      <div className="grid gap-6 lg:grid-cols-3"><Skeleton className="h-80 lg:col-span-2" /><Skeleton className="h-80" /></div>
    </div>
  );
}

export function Dashboard() {
  const { ws, can } = useWorkspace();
  const allowed = can("dashboard:view");
  const { data, error, isLoading, mutate } = useApi<DashboardData>(allowed ? "/app/dashboard" : null);
  const fy = ws.company ? currentFinancialYear(ws.company.fy_start_month) : null;

  const header = (
    <PageHeader
      title="Dashboard"
      description={
        <>
          {ws.company?.name ?? ws.tenant.name}
          {fy && <span className="num"> · {fy.label} ({fy.range})</span>}
        </>
      }
    />
  );

  if (!allowed) return <>{header}<NoAccess what="the dashboard" permission="dashboard:view" /></>;
  if (error) return <>{header}<ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the dashboard" /></>;
  if (isLoading || !data) return <>{header}<DashboardSkeleton /></>;

  const alerts = data.alerts.filter((a) => !BANNER_ALERT_CODES.includes(a.code));

  return (
    <>
      {header}
      <div className="space-y-6">
        {alerts.length > 0 && (
          <div className="space-y-2">
            {alerts.map((a) => (
              <Alert key={a.code} tone={a.level === "error" ? "danger" : a.level}
                actions={a.action ? <Link href={a.action.href} className="text-sm font-semibold underline underline-offset-2">{a.action.label}</Link> : undefined}>
                {a.message}
              </Alert>
            ))}
          </div>
        )}

        <OverdueAlert financials={data.financials} />

        <FinancialOverview financials={data.financials} restricted={data.financials_restricted} />

        <QuickActions />

        {data.financials?.available && (
          <div className="grid gap-6 lg:grid-cols-2">
            <RecentInvoices financials={data.financials} />
            <BankAndCash financials={data.financials} />
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2"><SetupChecklist items={data.checklist} /></div>
          <LicenseSummary license={data.license} />
        </div>

        <section aria-label="Your workspace" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {COUNT_TILES.map((t) =>
            t.href ? (
              <Link key={t.key} href={t.href} className="block rounded-[var(--radius-card)] transition-colors hover:bg-brand-50/40">
                <Stat label={t.label} value={number(data.counts[t.key])} />
              </Link>
            ) : (
              <Stat key={t.key} label={t.label} value={number(data.counts[t.key])} />
            ),
          )}
        </section>
      </div>
    </>
  );
}

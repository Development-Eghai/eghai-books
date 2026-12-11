"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { Badge, Card, CardHeader, DefList } from "@/components/ui/layout";
import { date, relativeDays } from "@/lib/format";
import { currentFinancialYear, LICENSE_STATE_LABEL, licenseTone } from "./helpers";
import type { DashboardData } from "./types";
import { useWorkspace } from "./workspace";

/** Plan + licence at a glance (server-derived values) and the company's current financial year (date logic only). */
export function LicenseSummary({ license }: { license: DashboardData["license"] }) {
  const { ws, can } = useWorkspace();
  const state = license.state as keyof typeof LICENSE_STATE_LABEL;
  const noExpiry = license.expires_at === null;
  return (
    <Card>
      <CardHeader
        title="Plan & licence"
        actions={can("subscription:view") ? <Link href="/app/settings/subscription" className="text-sm font-medium text-brand-700 hover:underline">Details</Link> : undefined}
      />
      <DefList
        items={[
          { label: "Plan", value: license.plan_name ?? "—" },
          { label: "Status", value: <Badge tone={licenseTone(state)}>{LICENSE_STATE_LABEL[state] ?? license.state}</Badge> },
          { label: noExpiry ? "Validity" : "Valid until", value: noExpiry ? (license.is_lifetime ? "Lifetime, no expiry" : "No expiry") : <span className="num">{date(license.expires_at)}</span> },
          { label: "Time left", value: noExpiry ? "—" : <span className="num">{relativeDays(license.days_remaining)}</span> },
        ]}
      />
      {ws.company && <FinancialYear startMonth={ws.company.fy_start_month} />}
    </Card>
  );
}

function FinancialYear({ startMonth }: { startMonth: number }) {
  const fy = currentFinancialYear(startMonth);
  return (
    <div className="mt-4 flex items-center gap-3 border-t border-line-soft pt-4">
      <CalendarDays size={18} className="shrink-0 text-brand-700" aria-hidden />
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Current financial year</p>
        <p className="num text-sm font-semibold text-ink">{fy.label} <span className="font-normal text-muted">· {fy.range}</span></p>
      </div>
    </div>
  );
}

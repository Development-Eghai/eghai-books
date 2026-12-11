"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { LicenseState } from "@/lib/types";
import { Alert, EmptyState } from "@/components/ui/layout";
import type { Reference } from "./types";
import { useWorkspace } from "./workspace";

// ------------------------------------------------------------------------------------------------ reference data
/** States, constitutions, industries, registration types, languages... from `GET /public/reference`. */
export function useReference() {
  const r = useApi<Reference>("/public/reference", { swr: { revalidateIfStale: false } });
  return { ref: r.data, isLoading: r.isLoading, error: r.error };
}

// ------------------------------------------------------------------------------------------------ financial year
const IST = "Asia/Kolkata";

/** Financial year containing "today" (India time) for a company whose year starts in `startMonth` (1-12). Pure date logic. */
export function currentFinancialYear(startMonth: number, now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "numeric" }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const sm = Math.min(12, Math.max(1, startMonth || 4));
  const startYear = m >= sm ? y : y - 1;
  const from = new Date(Date.UTC(startYear, sm - 1, 1));
  const to = new Date(Date.UTC(startYear + 1, sm - 1, 0)); // day 0 = last day of the previous month
  const label = sm === 1 ? `FY ${startYear}` : `FY ${startYear}–${String((startYear + 1) % 100).padStart(2, "0")}`;
  const fmt = (d: Date) => date(d.toISOString());
  return { label, range: `${fmt(from)} – ${fmt(to)}`, from, to };
}

// ------------------------------------------------------------------------------------------------ licence wording
export const LICENSE_STATE_LABEL: Record<LicenseState, string> = {
  trial: "Free trial", active: "Active", free_approved: "Free access", lifetime: "Lifetime", cancelled: "Cancelled",
  grace_period: "Grace period", expired: "Expired", suspended: "Suspended", terminated: "Closed", rejected: "Not approved",
  pending_approval: "Pending approval", pending_payment: "Pending payment", setup_incomplete: "Setup incomplete",
  not_started: "Not started", none: "No subscription",
};

export function licenseTone(state: LicenseState): "success" | "warning" | "danger" | "info" | "neutral" {
  switch (state) {
    case "active": case "lifetime": case "free_approved": return "success";
    case "trial": case "pending_approval": return "info";
    case "grace_period": case "pending_payment": case "cancelled": case "not_started": return "warning";
    case "expired": case "suspended": case "terminated": case "rejected": return "danger";
    default: return "neutral";
  }
}

// ------------------------------------------------------------------------------------------------ small shared UI
/** Friendly replacement for a screen the user's role cannot open (the server would answer 403). */
export function NoAccess({ what, permission }: { what: string; permission?: string }) {
  return (
    <EmptyState
      icon={<Lock size={28} aria-hidden />}
      title="You don't have access to this page"
      description={
        <>
          Your role doesn&apos;t include {what}. Ask the business owner or an administrator to change your role if you need it.
          {permission && <span className="mt-1 block text-xs text-muted">Required permission: <code>{permission}</code></span>}
        </>
      }
      action={<Link href="/app" className="text-sm font-medium text-brand-700 underline underline-offset-2">Back to dashboard</Link>}
    />
  );
}

/** Shown above edit screens when the licence is read-only (expired). */
export function ReadOnlyNotice() {
  const { writable, ws } = useWorkspace();
  if (writable) return null;
  return (
    <Alert tone="warning" title="Changes are blocked" className="mb-4"
      actions={<Link href="/app/settings/subscription" className="text-sm font-medium text-brand-700 underline underline-offset-2">View subscription</Link>}>
      {ws.license.reason ?? "Your subscription is not active."} You can still view your data.
    </Alert>
  );
}

/** Convenience: wrap a section so it renders only for users with `permission`; otherwise the NoAccess state. */
export function RequirePermission({ permission, what, children }: { permission: string; what: string; children: ReactNode }) {
  const { can } = useWorkspace();
  return can(permission) ? <>{children}</> : <NoAccess what={what} permission={permission} />;
}

// ------------------------------------------------------------------------------------------------ misc hooks
/** UI preference persisted in localStorage (never used for data). Hydrates after mount to avoid SSR mismatches. */
export function useLocalState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw) as T);
    } catch { /* ignore corrupt or blocked storage */ }
  }, [key]);
  const set = useCallback((v: T | ((p: T) => T)) => {
    setValue((prev) => {
      const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
      try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [key]);
  return [value, set];
}

/** Copy text to the clipboard; resolves false if the browser blocks it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

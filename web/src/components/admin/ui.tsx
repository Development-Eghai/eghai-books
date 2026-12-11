"use client";

import Link from "next/link";
import clsx from "clsx";
import type { ReactNode } from "react";
import { Alert, Card, Skeleton } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import type { ApiError } from "@/lib/api";
import { limit as limitText } from "@/lib/format";
import { useAdminPerms } from "./use-runner";

/** Error state for a failed GET, with retry. 403 gets a clearer "no permission" message. */
export function ErrorState({ error, onRetry, title }: { error: ApiError; onRetry?: () => void; title?: string }) {
  const denied = error.status === 403;
  return (
    <Alert
      tone={denied ? "warning" : "danger"}
      title={title ?? (denied ? "You do not have access to this" : "This could not be loaded")}
      actions={!denied && onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button> : undefined}
    >
      {denied ? "Your admin role does not include this permission. Ask a Super Admin if you need it." : error.message}
    </Alert>
  );
}

export function TableSkeleton({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-white p-3" role="status" aria-label="Loading">
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((__, c) => <Skeleton key={c} className="h-5" />)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Renders children only when the signed-in admin holds the permission (cosmetic; the server enforces it). */
export function RequirePermission({ perm, children }: { perm: string; children: ReactNode }) {
  const { can, isLoading } = useAdminPerms();
  if (isLoading) return null;
  if (!can(perm)) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Alert tone="warning" title="You do not have access to this page">
          Your admin role does not include the <code className="rounded bg-white/60 px-1">{perm}</code> permission. Ask a Super Admin if you need it.
        </Alert>
        <p className="mt-4 text-sm"><Link href="/admin" className="text-brand-700 hover:underline">Back to the dashboard</Link></p>
      </div>
    );
  }
  return <>{children}</>;
}

/** Linked KPI tile for the dashboard. */
export function StatTile({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: string; href?: string; tone?: "danger" | "warning" | "success" }) {
  const body = (
    <Card className={clsx("!p-4 transition-colors", href && "hover:border-brand-400 hover:bg-brand-50/30")}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={clsx("num mt-1 text-2xl font-semibold", tone === "danger" ? "text-danger-700" : tone === "warning" ? "text-warn-600" : "text-ink")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </Card>
  );
  return href ? <Link href={href} className="block rounded-[var(--radius-card)] focus-visible:outline-offset-0">{body}</Link> : body;
}

/** Usage vs limit bar. `limit` null = unlimited. */
export function Meter({ label, used, limit, unit }: { label: string; used: number; limit: number | null | undefined; unit?: string }) {
  const unlimited = limit === null;
  const known = typeof limit === "number";
  const pct = known && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : known && used > 0 ? 100 : 0;
  const over = known && used >= limit && limit >= 0 && used > 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink-soft">{label}</span>
        <span className="num font-medium text-ink">{used}{unit ? ` ${unit}` : ""} / {known ? limitText(limit) : unlimited ? "Unlimited" : "—"}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={known ? limit : undefined} aria-valuenow={used}>
        <div className={clsx("h-full rounded-full", over ? "bg-warn-600" : "bg-brand-500")} style={{ width: unlimited ? "8%" : `${pct}%` }} />
      </div>
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2 mt-1 flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-ink">{children}</h3>
      {aside}
    </div>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="num font-mono text-[13px]">{children}</span>;
}

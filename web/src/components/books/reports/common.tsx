"use client";

/**
 * Building blocks shared by every report / day-book screen: period pickers, the "About this report" block, print and CSV
 * buttons, ledger drill-down links and the loading / error shell.
 */
import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown, Download, Info, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/layout";
import { ErrorState } from "@/components/app/errors";
import { useWorkspace } from "@/components/app/workspace";
import { useApi } from "@/lib/api";
import { date } from "@/lib/format";
import type { FinancialYear } from "@/lib/books/types";
import { todayISO } from "@/components/books/shared";
import {
  boundsOfMonth, fyLabel, monthBounds, periodError, periodFromYear, type Period,
} from "./format";

// ------------------------------------------------------------------------------------------------ financial years
export interface FinancialYearsData { items: FinancialYear[]; current: string | null }

/** Financial years of the active company (`GET /app/financial-years`). */
export function useFinancialYears() {
  const r = useApi<FinancialYearsData>("/app/financial-years", { swr: { revalidateIfStale: false } });
  return { years: r.data?.items ?? [], currentId: r.data?.current ?? null, isLoading: r.isLoading, error: r.error };
}

// ------------------------------------------------------------------------------------------------ pickers
/**
 * Financial year / (optional) single month / custom range. Fully controlled: `value` always holds the resolved from/to,
 * so the screen just reads `value.from` / `value.to`. A range that is not a stored financial year is shown as "Custom".
 */
export function PeriodPicker({
  value, onChange, allowMonth = false, className,
}: { value: Period; onChange: (p: Period) => void; allowMonth?: boolean; className?: string }) {
  const { years } = useFinancialYears();
  const err = periodError(value);
  const match = value.kind === "fy" ? years.find((y) => y.starts_on === value.from && y.ends_on === value.to) : undefined;
  const selected = value.kind === "month" && allowMonth ? "month" : match ? `fy:${match.id}` : "custom";

  function choose(v: string) {
    if (v === "month") onChange({ kind: "month", ...monthBounds(value.from || todayISO()) });
    else if (v === "custom") onChange({ kind: "custom", from: value.from, to: value.to });
    else {
      const fy = years.find((y) => `fy:${y.id}` === v);
      if (fy) onChange(periodFromYear(fy));
    }
  }

  return (
    <div className={clsx("flex flex-wrap items-start gap-3", className)}>
      <Select label="Period" value={selected} onChange={(e) => choose(e.target.value)} className="w-full sm:w-60">
        {years.map((y) => (
          <option key={y.id} value={`fy:${y.id}`}>{fyLabel(y.label)}{y.status === "closed" ? " (closed)" : ""}</option>
        ))}
        {allowMonth && <option value="month">A single month</option>}
        <option value="custom">Custom dates</option>
      </Select>
      {selected === "month" && (
        <Input label="Month" type="month" value={value.from.slice(0, 7)} className="w-full sm:w-44"
          onChange={(e) => { const b = boundsOfMonth(e.target.value); if (b) onChange({ kind: "month", ...b }); }} />
      )}
      {selected === "custom" && (
        <>
          <Input label="From" type="date" value={value.from} max={value.to || undefined} className="w-full sm:w-44"
            onChange={(e) => onChange({ kind: "custom", from: e.target.value, to: value.to })} />
          <Input label="To" type="date" value={value.to} min={value.from || undefined} className="w-full sm:w-44"
            onChange={(e) => onChange({ kind: "custom", from: value.from, to: e.target.value })} />
        </>
      )}
      {selected.startsWith("fy:") && (
        <p className="num self-end pb-2.5 text-sm text-muted">{date(value.from)} – {date(value.to)}</p>
      )}
      {err && selected === "custom" && <p role="alert" className="w-full text-xs font-medium text-danger-600">{err}</p>}
    </div>
  );
}

/** Single "as of" date for point-in-time reports, with one-click shortcuts (today and the end of recent financial years). */
export function AsOfPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { years } = useFinancialYears();
  const today = todayISO();
  const ends = years.filter((y) => y.ends_on < today).slice(0, 3);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Input label="As of" type="date" value={value} onChange={(e) => onChange(e.target.value)} className="w-full sm:w-48" />
      <div className="flex flex-wrap gap-2 pb-0.5">
        <Button size="sm" variant="secondary" onClick={() => onChange(today)} disabled={value === today}>Today</Button>
        {ends.map((y) => (
          <Button key={y.id} size="sm" variant="secondary" onClick={() => onChange(y.ends_on)} disabled={value === y.ends_on}>
            End of {fyLabel(y.label)}
          </Button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ notes, print, csv
/** The server's honest caveats for a report, always shown (collapsible, open by default; printed with the report). */
export function AboutReport({ notes, title = "About this report" }: { notes: string[]; title?: string }) {
  if (notes.length === 0) return null;
  return (
    <details open className="group rounded-md border border-line bg-white text-sm print:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-4 py-2.5 font-medium text-ink hover:bg-canvas print:px-0 [&::-webkit-details-marker]:hidden">
        <Info size={16} className="shrink-0 text-info-600" aria-hidden />
        {title}
        <ChevronDown size={16} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180 print:hidden" aria-hidden />
      </summary>
      <ul className="space-y-1.5 border-t border-line-soft px-4 py-3 text-ink-soft print:px-0">
        {notes.map((n) => (
          <li key={n} className="flex gap-2.5"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted" aria-hidden />{n}</li>
        ))}
      </ul>
    </details>
  );
}

export function PrintButton({ className }: { className?: string }) {
  return (
    <Button variant="secondary" icon={<Printer size={16} aria-hidden />} className={clsx("print:hidden", className)} onClick={() => window.print()}>
      Print
    </Button>
  );
}

export function CsvButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <Button variant="secondary" icon={<Download size={16} aria-hidden />} className="print:hidden" onClick={onClick} disabled={disabled}>
      Download CSV
    </Button>
  );
}

/** Shown only when printing: which business, which report, which period. */
export function PrintHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const { ws } = useWorkspace();
  return (
    <div className="mb-4 hidden print:block">
      <p className="text-lg font-semibold">{ws.company?.name ?? ws.tenant.name}</p>
      <p className="text-base font-medium">{title}</p>
      <p className="text-sm text-muted">{subtitle}</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ links
/** Ledger name that drills into the ledger statement (built by the ledgers screen) when the user may open it. */
export function LedgerLink({ id, from, to, children }: { id: string | null | undefined; from: string; to: string; children: ReactNode }) {
  const { can } = useWorkspace();
  if (!id || !can("ledger:view")) return <>{children}</>;
  return (
    <Link href={`/app/accounting/ledgers/${id}?from=${from}&to=${to}`} className="rounded text-brand-700 underline-offset-2 hover:underline">
      {children}
    </Link>
  );
}

// ------------------------------------------------------------------------------------------------ states
export function ReportSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading report">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-9" />)}
    </div>
  );
}

/** Loading / error / content for a SWR-backed report. */
export function ReportBody({
  loading, error, onRetry, title, children,
}: { loading: boolean; error: unknown; onRetry: () => void; title?: string; children: ReactNode }) {
  if (error) return <ErrorState error={error} onRetry={onRetry} title={title ?? "We couldn't load this report"} />;
  if (loading) return <ReportSkeleton />;
  return <>{children}</>;
}

/** Right-aligned money cell content: negative amounts in the danger colour. */
export function Amount({ children, negative, className }: { children: ReactNode; negative?: boolean; className?: string }) {
  return <span className={clsx("num whitespace-nowrap", negative && "text-danger-700", className)}>{children}</span>;
}

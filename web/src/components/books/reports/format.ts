/**
 * Pure helpers for the report / day-book screens: amount display (negatives), plain-string date maths and the
 * period model. No arithmetic on money happens here - figures come from the server and are only formatted.
 */
import { money } from "@/lib/format";
import type { FinancialYear } from "@/lib/books/types";

/** Like `money()` but writes a negative as "-₹350.00" (money() would print "₹-350.00"). Strings are only formatted. */
export function fmtMoney(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return value.startsWith("-") ? `-${money(value.slice(1))}` : money(value);
}

/** True when a server amount string is negative (string check only - no number parsing). */
export function isNegative(value: string | null | undefined): boolean {
  return !!value && value.startsWith("-");
}

// ------------------------------------------------------------------------------------------------ date strings
export function monthStartISO(iso: string): string {
  return `${iso.slice(0, 8)}01`;
}

export function monthEndISO(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // day 0 of next month = last day of this one
}

export function monthBounds(iso: string): { from: string; to: string } {
  return { from: monthStartISO(iso), to: monthEndISO(iso) };
}

export function prevMonthBounds(iso: string): { from: string; to: string } {
  const d = new Date(`${monthStartISO(iso)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return monthBounds(d.toISOString().slice(0, 10));
}

export function isISODate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; // rejects 2026-02-30
}

/** "2026-04" -> bounds of that month. Returns null for anything that is not YYYY-MM. */
export function boundsOfMonth(ym: string): { from: string; to: string } | null {
  return /^\d{4}-\d{2}$/.test(ym) ? monthBounds(`${ym}-01`) : null;
}

/** FY label as shown to people: the server stores "2026-27"; make it "FY 2026-27". */
export function fyLabel(label: string): string {
  return /^\d/.test(label) ? `FY ${label.replace(/^(\d{4})-(\d{2,4})$/, "$1–$2")}` : label;
}

// ------------------------------------------------------------------------------------------------ period model
export type PeriodKind = "fy" | "month" | "custom";
export interface Period { kind: PeriodKind; from: string; to: string }

export function periodFromYear(fy: Pick<FinancialYear, "starts_on" | "ends_on">): Period {
  return { kind: "fy", from: fy.starts_on, to: fy.ends_on };
}

/** Valid = both dates present, well formed and in order. The server re-checks. */
export function periodError(p: { from: string; to: string }): string | null {
  if (!p.from || !p.to) return "Choose both a start and an end date.";
  if (!isISODate(p.from) || !isISODate(p.to)) return "Enter valid dates.";
  if (p.to < p.from) return "The end date cannot be before the start date.";
  return null;
}

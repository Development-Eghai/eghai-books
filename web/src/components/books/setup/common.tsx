"use client";

/** Small helpers shared by the bank, chart-of-accounts and voucher-settings screens. */
import { useCallback } from "react";
import { ApiError } from "@/lib/api";
import { fromPaise, toPaise, tryPaise } from "@/lib/books/decimal";
import type { DrCr } from "@/lib/books/types";
import { Badge } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { friendlyError, useReportError } from "@/components/app/errors";
import type { Nature } from "./types";

// ------------------------------------------------------------------------------------------------ account natures
export const NATURE_ORDER: Nature[] = ["asset", "liability", "equity", "income", "expense"];
export const NATURE_LABEL: Record<Nature, string> = {
  asset: "Asset", liability: "Liability", equity: "Capital and reserves", income: "Income", expense: "Expense",
};
export const NATURE_PLURAL: Record<Nature, string> = {
  asset: "Assets", liability: "Liabilities", equity: "Capital and reserves", income: "Income", expense: "Expenses",
};
const NATURE_TONE: Record<Nature, "info" | "warning" | "neutral" | "success"> = {
  asset: "info", liability: "warning", equity: "neutral", income: "success", expense: "neutral",
};

/** Text label + colour (status never relies on colour alone). */
export function NatureBadge({ nature }: { nature: Nature }) {
  return <Badge tone={NATURE_TONE[nature]}>{NATURE_LABEL[nature]}</Badge>;
}

/** Customers and suppliers live in these two groups; the server refuses to add groups under them. */
export const PARTY_GROUP_NAMES = ["Sundry Debtors", "Sundry Creditors"];

// ------------------------------------------------------------------------------------------------ amounts
/** Signed paise of a Dr/Cr balance: debit is positive, credit negative (the same convention the bank screen uses). */
export function signedPaise(v: DrCr | null | undefined): bigint {
  if (!v) return 0n;
  const p = tryPaise(v.amount) ?? 0n;
  return v.side === "Cr" ? -p : p;
}

export function drCrFromPaise(p: bigint): DrCr {
  return { amount: fromPaise(p < 0n ? -p : p), side: p < 0n ? "Cr" : "Dr" };
}

/** "-1250.00" -> "1250.00" (string only; no number conversion). */
export function absAmount(v: string): string {
  return v.startsWith("-") ? v.slice(1) : v;
}

export function isZero(v: string): boolean {
  return (tryPaise(v) ?? 0n) === 0n;
}

export function isNegative(v: string): boolean {
  return (tryPaise(v) ?? 0n) < 0n;
}

/** Does `v` parse as a plain amount? Used for the optional statement balance. */
export function isCompleteAmount(v: string): boolean {
  if (v.trim() === "") return false;
  try { toPaise(v); return true; } catch { return false; }
}

/** "50100123456" -> "•••• 3456". Never shows more than the last four characters. */
export function maskAccount(n: string | undefined | null): { text: string; last4: string } | null {
  const s = (n ?? "").replace(/\s+/g, "");
  if (!s) return null;
  const last4 = s.slice(-4);
  return { text: `•••• ${last4}`, last4 };
}

// ------------------------------------------------------------------------------------------------ errors
/** Server 422 messages keyed by field, flattened. */
export function fieldMessages(e: unknown): string[] {
  return e instanceof ApiError ? Object.values(e.fields) : [];
}

/** A message safe to show: field-level messages when the server sent them (a bare 422 only says "correct the fields"). */
export function describeError(e: unknown): string {
  const m = fieldMessages(e);
  return m.length ? m.join(" ") : friendlyError(e).message;
}

/** Toast for a failed action. Licence problems also refresh the workspace banner (via the shared reporter). */
export function useReportAction() {
  const toast = useToast();
  const report = useReportError();
  return useCallback((e: unknown) => {
    const m = fieldMessages(e);
    if (m.length) toast.error(m.join(" "));
    else report(e);
  }, [toast, report]);
}

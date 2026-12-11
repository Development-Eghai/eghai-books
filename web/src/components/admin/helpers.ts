/** Small, dependency-free helpers for the admin console (formatting + date previews). */
import { date as fmtDate, titleCase } from "@/lib/format";

export const DURATION_LABELS: Record<string, string> = {
  d7: "7 days", d30: "30 days", d90: "90 days", m6: "6 months", y1: "1 year", lifetime: "Lifetime", custom: "Custom",
};
export function durationLabel(code: string | null | undefined): string {
  return code ? DURATION_LABELS[code] ?? titleCase(code) : "—";
}

/** Today's calendar date in India (the server measures "today" in IST), as YYYY-MM-DD. */
export function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** YYYY-MM-DD for N days before today (IST). */
export function istDaysAgo(days: number): string {
  const [y, m, d] = istToday().split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days));
  return dt.toISOString().slice(0, 10);
}

function addMonthsUtc(d: Date, months: number): Date {
  const out = new Date(d.getTime());
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

export interface ExpiryInput {
  duration: string;
  startsOn?: string; // YYYY-MM-DD or ""
  customDays?: number | null;
  expiresOn?: string; // YYYY-MM-DD or ""
}

/** The moment access starts: now, or midnight IST of a future start date. */
export function startInstant(startsOn?: string): Date {
  if (startsOn && startsOn > istToday()) return new Date(`${startsOn}T00:00:00+05:30`);
  return new Date();
}

/**
 * Client-side PREVIEW of the expiry instant (the server is authoritative and mirrors services/subscriptions.compute_expiry).
 * Returns null for lifetime, `undefined` when the inputs are incomplete.
 */
export function previewExpiry(i: ExpiryInput): Date | null | undefined {
  if (i.duration === "lifetime") return null;
  const start = startInstant(i.startsOn);
  switch (i.duration) {
    case "d7": return new Date(start.getTime() + 7 * 86400000);
    case "d30": return new Date(start.getTime() + 30 * 86400000);
    case "d90": return new Date(start.getTime() + 90 * 86400000);
    case "m6": return addMonthsUtc(start, 6);
    case "y1": return addMonthsUtc(start, 12);
    case "custom":
      if (i.expiresOn) return new Date(new Date(`${i.expiresOn}T00:00:00+05:30`).getTime() + 86400000);
      if (i.customDays && i.customDays > 0) return new Date(start.getTime() + i.customDays * 86400000);
      return undefined;
    default: return undefined;
  }
}

/**
 * Human text for the PREVIEWED last day of access: a date string, "Lifetime" semantics via null, or undefined when incomplete.
 * Date-based custom ends show the chosen date itself (the server stores midnight after it).
 */
export function previewExpiryDate(i: ExpiryInput): string | null | undefined {
  if (i.duration === "custom" && i.expiresOn) return fmtDate(`${i.expiresOn}T12:00:00+05:30`);
  const e = previewExpiry(i);
  if (e === null || e === undefined) return e;
  return fmtDate(e.toISOString());
}

/**
 * Date-only text for an expiry instant. The server stores "through the end of day X" as midnight (IST) at the start of the
 * next day, so an expiry that falls exactly on IST midnight is shown as the previous day (the last day of access).
 */
export function expiryDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const ist = new Date(d.getTime() + 330 * 60000);
  const atMidnight = ist.getUTCHours() === 0 && ist.getUTCMinutes() === 0 && ist.getUTCSeconds() === 0;
  return fmtDate(atMidnight ? new Date(d.getTime() - 1000).toISOString() : iso);
}

export function expiryCell(expiresAt: string | null | undefined, isLifetime: boolean): string {
  if (isLifetime) return "Lifetime";
  return expiresAt ? expiryDate(expiresAt) : "—";
}

/** "Chrome on Windows" from a User-Agent string; falls back to a truncated raw value. */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return "—";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? (ua.length > 40 ? ua.slice(0, 40) + "…" : ua);
}

export function pluralise(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Digits only (for numeric inputs that must stay strings while editing). */
export function digitsOnly(s: string): string {
  return s.replace(/\D+/g, "");
}

/** Group a secret in blocks of 4 characters for easier manual entry. */
export function groupBy4(s: string): string {
  return s.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
}

/** Only allow same-site admin paths as post-login redirects. */
export function safeAdminNext(next: string | null | undefined): string {
  if (next && next.startsWith("/admin") && !next.startsWith("//") && !next.includes("://") && !next.startsWith("/admin/login")) return next;
  return "/admin";
}

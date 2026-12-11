/** Formatting helpers. Money arrives as strings from the API; it is only ever FORMATTED here, never computed on. */

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1234567.5" -> "₹12,34,567.50" (Indian digit grouping). Returns "—" for null/undefined/blank. */
export function money(value: string | number | null | undefined, currency = "INR"): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  const symbol = currency === "INR" ? "₹" : currency + " ";
  return symbol + inr.format(n);
}

export function number(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : new Intl.NumberFormat("en-IN").format(value);
}

/** null = unlimited (plan/licence limits). */
export function limit(value: number | null | undefined): string {
  return value === null || value === undefined ? "Unlimited" : new Intl.NumberFormat("en-IN").format(value);
}

export function date(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts }).format(d);
}

export function dateTime(iso: string | null | undefined): string {
  return date(iso, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
}

export function relativeDays(days: number | null | undefined): string {
  if (days === null || days === undefined) return "No expiry";
  if (days > 1) return `${days} days left`;
  if (days === 1) return "1 day left";
  if (days === 0) return "Expires today";
  return `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
}

export function megabytes(mb: number | null | undefined): string {
  if (mb === null || mb === undefined) return "Unlimited";
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`;
}

export function titleCase(s: string | null | undefined): string {
  return (s ?? "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

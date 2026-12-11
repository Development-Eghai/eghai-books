/**
 * String-only helpers for amounts typed into forms. Nothing here converts an amount to a float: the value the user typed
 * is validated with a pattern and sent to the server as the same string, and the server stays the authority.
 */

/** "" -> "" ; ".5" -> "0.5" ; "5." -> "5". Commas are not expected (MoneyInput strips them). */
export function normaliseAmount(value: string): string {
  let s = value.trim();
  if (s === "") return "";
  if (s.startsWith(".")) s = "0" + s;
  if (s.endsWith(".")) s = s.slice(0, -1);
  return s;
}

/** Blank is fine (returns null). Otherwise a message when the amount has too many digits or decimals. */
export function amountError(value: string, opts: { decimals: number; maxInt: number }): string | null {
  const s = normaliseAmount(value);
  if (s === "") return null;
  const re = new RegExp(`^\\d{1,${opts.maxInt}}(\\.\\d{1,${opts.decimals}})?$`);
  if (re.test(s)) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const [whole, frac = ""] = s.split(".");
    if (whole.length > opts.maxInt) return "This amount is too large.";
    if (frac.length > opts.decimals) return `Use at most ${opts.decimals} decimal places.`;
  }
  return "Enter a valid amount, like 1500 or 1500.50.";
}

/** The amount to send, or null when blank. Call only after `amountError` returned null. */
export function amountOrNull(value: string): string | null {
  const s = normaliseAmount(value);
  return s === "" ? null : s;
}

/** True for "0", "0.00", ".0", "" (string check, no number parsing). */
export function isZeroAmount(value: string | null | undefined): boolean {
  return /^0*(\.0*)?$/.test((value ?? "").trim());
}

/** Drop trailing zeros of a plain decimal string: "18.000" -> "18", "0.250" -> "0.25". Used to compare rates as text. */
export function trimDecimal(value: string): string {
  const s = value.trim();
  if (!s.includes(".")) return s;
  return s.replace(/0+$/, "").replace(/\.$/, "");
}

export const orNull = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

/** Indian digit grouping of a plain digit string: "1234567" -> "12,34,567". */
function groupIndian(int: string): string {
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3);
  return rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
}

/**
 * Display a unit rate / price without losing precision: at least 2 decimals, up to the 4 the server stores.
 * "1180.5000" -> "₹1,180.50", "1.2345" -> "₹1.2345". Pure string work (`money()` would round to 2 places).
 */
export function formatRate(value: string | null | undefined): string {
  const s = (value ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return "—";
  const [whole, frac = ""] = s.split(".");
  let f = frac.replace(/0+$/, "");
  if (f.length < 2) f = f.padEnd(2, "0");
  return `₹${groupIndian(whole.replace(/^0+(?=\d)/, ""))}.${f}`;
}

/** Message when a GST rate typed by the user is not a plain 0-100 figure with at most 3 decimals; null when fine. */
export function rateError(value: string): string | null {
  const s = value.trim();
  if (s === "") return "Enter the GST rate.";
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(s)) return "Enter a rate like 18 or 2.5 (at most 3 decimal places).";
  const [whole, frac = ""] = s.split(".");
  if (Number(whole) > 100 || (Number(whole) === 100 && /[1-9]/.test(frac))) return "A GST rate cannot be more than 100%.";
  return null;
}

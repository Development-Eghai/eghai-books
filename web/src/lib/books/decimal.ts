/**
 * Exact money arithmetic for the few places the browser must add things up (allocation totals, journal Dr/Cr totals).
 * Amounts are handled as integer PAISE in a BigInt, so there is never a float or a rounding error. The server remains
 * the authority: it re-validates every figure, and tax is always computed server-side.
 */

const MONEY_RE = /^-?\d+(\.\d{1,2})?$/;

/** "1234.5" -> 123450n. "" -> 0n. Throws RangeError on anything that is not a plain amount with at most 2 decimals. */
export function toPaise(value: string | null | undefined): bigint {
  const s = (value ?? "").trim();
  if (s === "") return 0n;
  if (!MONEY_RE.test(s)) throw new RangeError(`Not a valid amount: ${s}`);
  const neg = s.startsWith("-");
  const [whole, frac = ""] = (neg ? s.slice(1) : s).split(".");
  const paise = BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
  return neg ? -paise : paise;
}

/** Like toPaise but returns null instead of throwing (use while the user is still typing). */
export function tryPaise(value: string | null | undefined): bigint | null {
  try { return toPaise(value); } catch { return null; }
}

/** 123450n -> "1234.50". */
export function fromPaise(p: bigint): string {
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const s = `${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}

export function sumPaise(values: (string | null | undefined)[]): bigint {
  return values.reduce<bigint>((acc, v) => acc + (tryPaise(v) ?? 0n), 0n);
}

/** -1 | 0 | 1 comparing two amount strings exactly. */
export function cmpMoney(a: string, b: string): -1 | 0 | 1 {
  const x = toPaise(a), y = toPaise(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen",
  "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} Hundred`); n %= 100; }
  if (n >= 20) { parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "")); }
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** Indian numbering words for a whole number (Crore / Lakh / Thousand). */
function rupeesInWords(n: bigint): string {
  if (n === 0n) return "Zero";
  const units: [bigint, string][] = [[10000000n, "Crore"], [100000n, "Lakh"], [1000n, "Thousand"]];
  const out: string[] = [];
  let rest = n;
  for (const [size, name] of units) {
    const q = rest / size;
    if (q > 0n) { out.push(`${rupeesInWords(q)} ${name}`); rest %= size; }
  }
  if (rest > 0n) out.push(below1000(Number(rest)));
  return out.join(" ");
}

/** "123456.50" -> "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only". */
export function amountInWords(value: string): string {
  const p = toPaise(value);
  const abs = p < 0n ? -p : p;
  const rupees = abs / 100n, paise = Number(abs % 100n);
  let words = `Rupees ${rupeesInWords(rupees)}`;
  if (paise > 0) words += ` and ${below1000(paise)} Paise`;
  return `${p < 0n ? "Minus " : ""}${words} Only`;
}

// ------------------------------------------------------------------------------------------------ line estimate
/** "12.5" with scale 3 -> 12500n; null when not a plain non-negative decimal with at most `scale` places. */
function scaled(v: string, scale: number): bigint | null {
  const s = v.trim();
  if (!/^\d*(\.\d*)?$/.test(s) || s === "" || s === ".") return null;
  const [w, f = ""] = s.split(".");
  if (f.length > scale) return null;
  return BigInt(w || "0") * 10n ** BigInt(scale) + BigInt((f + "0".repeat(scale)).slice(0, scale) || "0");
}
const halfUp = (n: bigint, d: bigint) => (n + d / 2n) / d;   // n >= 0

/**
 * The figures of one line before the server has answered (no customer chosen yet), worked out EXACTLY the way
 * backend/app/domain/tax.py does (paise, half-up), assuming GST is charged within the state (CGST + SGST).
 * The server's figures replace this as soon as it answers. Null when the line is not complete.
 */
export function lineEstimate(qty: string, rate: string, discountKind: "percent" | "amount", discount: string, gst: string, pit: boolean):
  { taxable: string; tax: string; total: string } | null {
  const q = scaled(qty, 4), r = scaled(rate, 4);
  if (q === null || r === null || q === 0n) return null;
  const gross = halfUp(q * r, 1_000_000n);                                   // scale 8 -> paise
  let disc = 0n;
  if (discount.trim() !== "") {
    const d = scaled(discount, discountKind === "percent" ? 3 : 2);
    if (d === null) return null;
    disc = discountKind === "percent" ? halfUp(gross * d, 100_000n) : d;   // gross x pct / 100 (pct at scale 3)
  }
  if (disc > gross) return null;
  const after = gross - disc;
  const g = gst.trim() === "" ? 0n : scaled(gst, 3);
  if (g === null) return null;
  const taxable = pit && g > 0n ? halfUp(after * 100_000n, 100_000n + g) : after;
  const tax = 2n * halfUp(taxable * g, 200_000n);                           // CGST + SGST, each rounded like the server
  return { taxable: fromPaise(taxable), tax: fromPaise(tax), total: fromPaise(taxable + tax) };
}

/**
 * Arithmetic for the landing page's sample invoice. Amounts are whole paise in BigInt, rounded half up, the way the
 * books are kept: GST is worked out and rounded per line, then the invoice total is rounded to the nearest rupee.
 */

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A GSTIN with a correct check digit, for a placeholder PAN. */
export function sampleGstin(stateCode: string, pan = "ABCDE1234F", entity = "1"): string {
  const body = `${stateCode}${pan}${entity}Z`;
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const p = GSTIN_CHARS.indexOf(body[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return body + GSTIN_CHARS[(36 - (sum % 36)) % 36];
}

export const HOME_STATE = { code: "33", name: "Tamil Nadu" };
export const STATES = [
  HOME_STATE,
  { code: "29", name: "Karnataka" },
  { code: "32", name: "Kerala" },
  { code: "27", name: "Maharashtra" },
  { code: "07", name: "Delhi" },
];

/** Inter-State invoices to unregistered buyers above this go to GSTR-1 Table 5 (from 1 August 2024). */
export const B2CL_LIMIT_PAISE = 100_000_00n;

/** "12.5" -> 1250n paise; anything that is not a plain amount is 0. */
export function toPaise(s: string): bigint {
  const m = /^(\d{0,9})(?:\.(\d{0,2}))?$/.exec(s.trim());
  if (!m || (!m[1] && !m[2])) return 0n;
  return BigInt(m[1] || "0") * 100n + BigInt((m[2] || "").padEnd(2, "0"));
}

/** "18" -> 18000n, "0.25" -> 250n: the rate in thousandths of a percent. */
function rateMilli(rate: string): bigint {
  const [w, f = ""] = rate.split(".");
  return BigInt(w || "0") * 1000n + BigInt(f.padEnd(3, "0").slice(0, 3));
}

/** n / d rounded half up, for n >= 0 and d > 0. */
function divRound(n: bigint, d: bigint): bigint {
  return (n * 2n + d) / (2n * d);
}

export interface DemoLine { name: string; code: string; qty: string; rate: string; gst: string }

export interface LineResult { taxable: bigint; igst: bigint; cgst: bigint; sgst: bigint; gst: string }

export interface InvoiceResult {
  inter: boolean;
  lines: LineResult[];
  taxable: bigint; igst: bigint; cgst: bigint; sgst: bigint;
  total: bigint; roundOff: bigint; grandTotal: bigint;
  /** Lines grouped by rate, as GSTR-1 reports them. */
  byRate: { gst: string; taxable: bigint; igst: bigint; cgst: bigint; sgst: bigint }[];
}

export function computeInvoice(lines: DemoLine[], posCode: string): InvoiceResult {
  const inter = posCode !== HOME_STATE.code;
  const out: LineResult[] = lines.map((l) => {
    const qty = BigInt(Math.max(0, Math.min(99999, Math.floor(Number(l.qty) || 0))));
    const taxable = qty * toPaise(l.rate);
    const r = rateMilli(l.gst);
    if (inter) return { taxable, igst: divRound(taxable * r, 100_000n), cgst: 0n, sgst: 0n, gst: l.gst };
    const half = divRound(taxable * r, 200_000n);
    return { taxable, igst: 0n, cgst: half, sgst: half, gst: l.gst };
  });
  const sum = (k: "taxable" | "igst" | "cgst" | "sgst") => out.reduce((a, l) => a + l[k], 0n);
  const taxable = sum("taxable"), igst = sum("igst"), cgst = sum("cgst"), sgst = sum("sgst");
  const total = taxable + igst + cgst + sgst;
  const grandTotal = ((total + 50n) / 100n) * 100n;
  const rates = new Map<string, InvoiceResult["byRate"][number]>();
  for (const l of out) {
    const g = rates.get(l.gst) ?? { gst: l.gst, taxable: 0n, igst: 0n, cgst: 0n, sgst: 0n };
    g.taxable += l.taxable; g.igst += l.igst; g.cgst += l.cgst; g.sgst += l.sgst;
    rates.set(l.gst, g);
  }
  return { inter, lines: out, taxable, igst, cgst, sgst, total, roundOff: grandTotal - total, grandTotal, byRate: [...rates.values()] };
}

const INR = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1234567n -> "12,345.67" (Indian digit grouping). */
export function rupees(paise: bigint): string {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${INR.format(Number(whole)).replace(/\.00$/, "")}.${frac}`;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Whole rupees in words, Indian style: crore, lakh, thousand. */
export function rupeesInWords(paise: bigint): string {
  let n = Number(paise / 100n);
  if (n === 0) return "Rupees Zero Only";
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000); n %= 1_00_00_000;
  const lakh = Math.floor(n / 1_00_000); n %= 1_00_000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 1000 ? rupeesInWords(BigInt(crore) * 100n).replace(/^Rupees | Only$/g, "") : below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return `Rupees ${parts.join(" ")} Only`;
}

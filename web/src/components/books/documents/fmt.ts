/**
 * Display-only helpers for the documents screens. Nothing here changes a figure: quantities, rates and percentages are
 * only FORMATTED (grouping, trailing zeros) and every sum or comparison of money goes through `lib/books/decimal.ts`.
 */
import type { DocumentDetail, PartySnapshot, SellerSnapshot } from "@/lib/books/types";
import { money } from "@/lib/format";

const qtyFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 4 });
const rateFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const pctFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 3 });

/** "2" -> "2", "1.5000" -> "1.5". Quantities keep up to 4 decimals. */
export function fmtQty(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? qtyFmt.format(n) : "—";
}

/** Unit rates keep up to 4 decimals (money() would round them to 2). */
export function fmtRate(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? rateFmt.format(n) : "—";
}

export function fmtPct(v: string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `${pctFmt.format(n)}%` : "—";
}

/** True for "", "0", "0.00", ".": used to decide whether a typed discount is really present (string test, no arithmetic). */
export function isZeroText(v: string | null | undefined): boolean {
  return /^\s*0*\.?0*\s*$/.test(v ?? "");
}

export function documentTypeLabel(t: DocumentDetail["document_type"]): string {
  return t === "tax_invoice" ? "Tax invoice" : "Bill of supply";
}

export function regimeLabel(regime: "intra" | "inter" | "none", heads?: { utgst?: boolean }): string {
  if (regime === "inter") return "Inter-state: IGST";
  if (regime === "intra") return heads?.utgst ? "Intra-state: CGST + UTGST" : "Intra-state: CGST + SGST";
  return "No GST charged";
}

/** Server validation messages are written for people except the raw schema ones (pydantic). Reword those. */
export function friendlyFieldMessage(key: string, message: string): string {
  const last = key.split(".").pop() ?? key;
  if (/valid decimal|valid number|valid integer|should be a valid/i.test(message)) {
    if (last === "quantity") return "Enter a quantity greater than zero.";
    if (last === "rate") return "Enter the rate.";
    if (last === "bill_total") return "Enter the total as an amount, like 1180.00.";
    if (last === "amount") return "Enter an amount greater than zero.";
    return "Enter a valid number.";
  }
  if (/greater than 0\b/i.test(message)) {
    if (last === "quantity") return "Quantity must be greater than zero.";
    if (last === "amount") return "Enter an amount greater than zero.";
  }
  if (/valid UUID|uuid/i.test(message)) {
    if (last === "party_id") return "Choose a party.";
    if (last === "account_ledger_id") return "Choose a cash or bank account.";
    return "Choose a value.";
  }
  if (/valid date|date/i.test(message) && /input should be/i.test(message)) return "Enter a valid date.";
  if (/^field required$/i.test(message)) return "This field is required.";
  return message;
}

/** The lines of an address block for print/view: skips blanks, joins city + PIN. */
export function addressLines(p: Pick<PartySnapshot, "address_line1" | "address_line2" | "city" | "pin_code" | "state_name">): string[] {
  const cityPin = [p.city, p.pin_code].filter(Boolean).join(" - ");
  return [p.address_line1, p.address_line2, cityPin || null, p.state_name].filter((x): x is string => !!x && x.trim() !== "");
}

export function sellerName(s: SellerSnapshot): string {
  return s.legal_name || s.name;
}

/** money() with the minus sign in front of the rupee sign ("-₹0.40", not "₹-0.40"). */
export function signedMoney(v: string | null | undefined): string {
  return v && v.startsWith("-") ? `-${money(v.slice(1))}` : money(v);
}

/** An amount without the rupee sign, for dense print tables whose header already says "(₹)". */
export function amt(v: string | null | undefined): string {
  return money(v).replace(/^₹/, "");
}

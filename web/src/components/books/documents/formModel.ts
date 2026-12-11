/**
 * Form state for a sales invoice / purchase bill and its conversion to the API payload.
 *
 * Money, quantities and rates stay STRINGS the whole way. Tax and totals are never computed here: the form sends its state
 * to the server's /preview endpoint and shows what comes back.
 *
 * "Defaults" rule: when an item is picked its HSN, unit, rate, GST rate, price-includes-tax and description are DISPLAYED in
 * the line, but they are only SENT if the user edits them (`edited`). Untouched fields are left out of the payload so the
 * server fills in the item's current values itself.
 */
import { addDaysISO, todayISO } from "@/components/books/shared";
import type { DocDirection, DocumentDetail, DocumentInput, DocumentLineInput, Item, Party } from "@/lib/books/types";
import { friendlyFieldMessage, isZeroText } from "./fmt";

export type LineField = "desc" | "hsn" | "unit" | "rate" | "gst" | "pit";

export interface LineState {
  /** Stable React key (not sent anywhere). */
  key: string;
  item: Item | null;
  description: string;
  hsn: string;
  quantity: string;
  unit: string;
  rate: string;
  discountKind: "percent" | "amount";
  discount: string;
  gst: string;
  pit: boolean;
  /** Fields the user (or a loaded draft) set explicitly. Only these are sent when an item supplies a default. */
  edited: Partial<Record<LineField, true>>;
}

export interface FormState {
  party: Party | null;
  invoiceDate: string;
  dueDate: string;
  /** Once the user types a due date we stop deriving it from the credit period. */
  dueTouched: boolean;
  reference: string;
  /** "" = the customer's state (server default). */
  placeOfSupply: string;
  /** "" = the business's default registration. */
  gstRegistrationId: string;
  notes: string;
  terms: string;
  billTotal: string;
  lines: LineState[];
}

export const MAX_LINES = 200;

let seq = 0;
export const nextKey = () => `line-${++seq}`;

export function newLine(): LineState {
  return {
    key: nextKey(), item: null, description: "", hsn: "", quantity: "1", unit: "", rate: "", discountKind: "percent", discount: "", gst: "18",
    pit: false, edited: {},
  };
}

/** The line with an item's defaults displayed (nothing marked as edited, so nothing is sent for them). */
/** "1000.0000" -> "1000", "12.5000" -> "12.5" (display only; the value is the same number). */
const trimZeros = (v: string) => (v.includes(".") ? v.replace(/\.?0+$/, "") : v);

export function applyItem(l: LineState, item: Item, direction: DocDirection): LineState {
  return {
    ...l, item, description: item.name, hsn: item.hsn_sac ?? "", unit: item.unit,
    rate: trimZeros(direction === "sale" ? item.sale_price : item.purchase_price), gst: trimZeros(item.gst_rate), pit: item.price_includes_tax, edited: {},
  };
}

/** Removing the item keeps what is on screen, now as the user's own explicit values. */
export function detachItem(l: LineState): LineState {
  const edited: LineState["edited"] = { desc: true, hsn: true, unit: true, rate: true, gst: true, pit: true };
  return { ...l, item: null, edited };
}

export function dueFromCredit(party: Party | null, invoiceDate: string): string {
  if (!party || party.credit_period_days === null || party.credit_period_days === undefined || !invoiceDate) return "";
  return addDaysISO(invoiceDate, party.credit_period_days);
}

export function emptyForm(party: Party | null = null): FormState {
  const invoiceDate = todayISO();
  return {
    party, invoiceDate, dueDate: dueFromCredit(party, invoiceDate), dueTouched: false, reference: "", placeOfSupply: "", gstRegistrationId: "",
    notes: "", terms: "", billTotal: "", lines: [newLine()],
  };
}

/** Rebuild the form from a saved draft. Everything stored in the draft is explicit, so it is all marked as edited. */
export function formFromDetail(d: DocumentDetail, party: Party, items: Map<string, Item>): FormState {
  const lines: LineState[] = d.lines.map((l) => {
    const item = l.item_id ? items.get(l.item_id) ?? null : null;
    const percent = !isZeroText(l.discount_percent);
    return {
      key: nextKey(), item, description: l.description, hsn: l.hsn_sac ?? "", quantity: l.quantity, unit: l.unit, rate: l.rate,
      discountKind: percent ? "percent" : "amount",
      discount: percent ? l.discount_percent : isZeroText(l.discount_amount) ? "" : l.discount_amount,
      gst: l.gst_rate, pit: l.price_includes_tax, edited: { desc: true, hsn: true, unit: true, rate: true, gst: true, pit: true },
    };
  });
  // A sale's place of supply defaults to the customer's state (or the seller's when the customer has none). Only a different
  // stored value means the user chose it explicitly, so only then is it carried into the form.
  const derivedPos = party.state_code ?? d.seller_state_code;
  const explicitPos = d.direction === "sale" && d.place_of_supply && d.place_of_supply !== derivedPos ? d.place_of_supply : "";
  return {
    party, invoiceDate: d.invoice_date, dueDate: d.due_date ?? "", dueTouched: true, reference: d.reference_no ?? "",
    placeOfSupply: explicitPos, gstRegistrationId: d.direction === "sale" ? d.gst_registration_id ?? "" : "",
    notes: d.notes ?? "", terms: d.terms ?? "", billTotal: "", lines: lines.length ? lines : [newLine()],
  };
}

// ------------------------------------------------------------------------------------------------ payload
/** "5." -> "5", "." -> "" (a half-typed number is not sent as-is). */
export function cleanDecimal(v: string): string {
  const t = v.trim();
  if (t === "" || t === ".") return "";
  return t.endsWith(".") ? t.slice(0, -1) : t;
}

const nz = (v: string): string | undefined => {
  const t = v.trim();
  return t === "" ? undefined : t;
};

export function isBlankLine(l: LineState): boolean {
  return !l.item && l.description.trim() === "" && l.rate.trim() === "" && l.hsn.trim() === "";
}

export function lineInput(l: LineState): DocumentLineInput {
  const out: DocumentLineInput = { quantity: cleanDecimal(l.quantity) };
  if (l.item) out.item_id = l.item.id;
  const desc = nz(l.description);
  if (desc && (!l.item || l.edited.desc)) out.description = desc;
  const hsn = nz(l.hsn);
  if (hsn && (!l.item || l.edited.hsn)) out.hsn_sac = hsn;
  const unit = nz(l.unit);
  if (unit && (!l.item || l.edited.unit)) out.unit = unit;
  const rate = cleanDecimal(l.rate);
  if (rate && (!l.item || l.edited.rate)) out.rate = rate;
  const gst = cleanDecimal(l.gst);
  if (gst && (!l.item || l.edited.gst)) out.gst_rate = gst;
  if (l.edited.pit) out.price_includes_tax = l.pit;
  const disc = cleanDecimal(l.discount);
  if (disc && !isZeroText(disc)) {
    if (l.discountKind === "percent") out.discount_percent = disc;
    else out.discount_amount = disc;
  }
  return out;
}

export interface Built {
  /** What the preview endpoint receives: only what affects the figures. */
  preview: DocumentInput;
  /** What a save sends (without `post`, which the caller sets). */
  save: DocumentInput;
  /** payload line index -> LineState.key, to put server errors on the right line. */
  lineKeys: string[];
}

/** Null until there is enough to ask the server for totals (a party, a date and at least one non-blank line). */
export function buildPayload(f: FormState, direction: DocDirection): Built | null {
  if (!f.party || !f.invoiceDate) return null;
  const used = f.lines.filter((l) => !isBlankLine(l));
  if (used.length === 0) return null;
  const preview: DocumentInput = { party_id: f.party.id, invoice_date: f.invoiceDate, lines: used.map(lineInput) };
  if (direction === "sale") {
    if (f.placeOfSupply) preview.place_of_supply = f.placeOfSupply;
    if (f.gstRegistrationId) preview.gst_registration_id = f.gstRegistrationId;
  }
  if (direction === "purchase") {
    const bt = cleanDecimal(f.billTotal);
    if (bt) preview.bill_total = bt;
  }
  const save: DocumentInput = {
    ...preview, due_date: f.dueDate || null, reference_no: nz(f.reference) ?? null, notes: nz(f.notes) ?? null, terms: nz(f.terms) ?? null,
  };
  return { preview, save, lineKeys: used.map((l) => l.key) };
}

// ------------------------------------------------------------------------------------------------ errors
/** Keys that have their own input on the form. Anything else is shown in the alert at the top. */
export const INLINE_KEYS = ["party_id", "invoice_date", "due_date", "reference_no", "place_of_supply", "gst_registration_id", "bill_total", "notes", "terms"] as const;

export interface MappedErrors {
  form: Record<string, string>;
  /** by LineState.key, then by field (`quantity`, `rate`, ... or `_` for the whole line). */
  lines: Record<string, Record<string, string>>;
  /** Messages that do not belong to any single input. */
  general: string[];
}

export const NO_ERRORS: MappedErrors = { form: {}, lines: {}, general: [] };

export function mapErrors(fields: Record<string, string>, lineKeys: string[]): MappedErrors {
  const out: MappedErrors = { form: {}, lines: {}, general: [] };
  for (const [key, raw] of Object.entries(fields)) {
    const msg = friendlyFieldMessage(key, raw);
    const m = /^lines\.(\d+)(?:\.(.+))?$/.exec(key);
    if (m) {
      const lineKey = lineKeys[Number(m[1])];
      if (lineKey) {
        (out.lines[lineKey] ??= {})[m[2] ?? "_"] = msg;
        continue;
      }
    }
    if ((INLINE_KEYS as readonly string[]).includes(key)) out.form[key] = msg;
    else if (key === "_" && /due date/i.test(msg)) out.form.due_date = msg;
    else out.general.push(msg);
  }
  return out;
}

/** Keys of a credit / debit note that have their own place on the note form (`lines` = the document-level "only N can still be credited"). */
const NOTE_KEYS = ["original_invoice_id", "note_reason", "lines"] as const;

/** Like `mapErrors`, plus the three keys only notes have (put under `form`, so the note form can show them beside the field they belong to). */
export function mapNoteErrors(fields: Record<string, string>, lineKeys: string[]): MappedErrors {
  const own: Record<string, string> = {};
  const rest: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) ((NOTE_KEYS as readonly string[]).includes(k) ? own : rest)[k] = v;
  const out = mapErrors(rest, lineKeys);
  for (const [k, v] of Object.entries(own)) {
    out.form[k] = /uuid/i.test(v) ? "Choose the invoice or bill this note corrects." : /at least 1 item/i.test(v) ? "Add at least one line." : friendlyFieldMessage(k, v);
  }
  return out;
}

export function hasErrors(e: MappedErrors): boolean {
  return Object.keys(e.form).length > 0 || Object.keys(e.lines).length > 0 || e.general.length > 0;
}

export function partyFromSnapshot(d: DocumentDetail): Party {
  const p = d.party;
  return {
    id: d.party_id, kind: d.direction === "sale" ? "customer" : "supplier", name: p.name, ledger_id: "", gst_treatment: p.gst_treatment ?? "unregistered",
    gstin: p.gstin, pan: null, state_code: p.state_code, state_name: p.state_name, address_line1: p.address_line1, address_line2: p.address_line2,
    city: p.city, pin_code: p.pin_code, contact_person: null, email: p.email, phone: p.phone, credit_period_days: null, credit_limit: null,
    notes: null, is_active: true, balance: null,
  };
}

export function itemFromLine(l: DocumentDetail["lines"][number], direction: DocDirection): Item {
  return {
    id: l.item_id ?? "", name: l.description, sku: null, barcode: null, kind: "product", hsn_sac: l.hsn_sac, unit: l.unit, gst_rate: l.gst_rate,
    sale_price: direction === "sale" ? l.rate : "0", purchase_price: direction === "purchase" ? l.rate : "0",
    price_includes_tax: l.price_includes_tax, description: null, is_active: true,
  };
}

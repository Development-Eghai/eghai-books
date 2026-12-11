/**
 * Form state for a credit note (against a sales invoice) or a debit note (against a purchase bill) and its payload.
 *
 * Like the invoice form, money / quantities / rates stay STRINGS and nothing is computed here: the lines are COPIED from the
 * original document (the user then reduces quantities or removes lines) and the server's /preview works out every figure.
 * A note follows the place of supply and GST registration of the document it corrects, so neither is sent.
 */
import { todayISO } from "@/components/books/shared";
import { isBlankLine, lineInput, newLine, nextKey, type LineState } from "@/components/books/documents/formModel";
import { isZeroText } from "@/components/books/documents/fmt";
import type { Creditable, DocumentDetail, DocumentInput, DocumentLine, Item, Party } from "@/lib/books/types";

type NoteReason = NonNullable<DocumentInput["note_reason"]>;

export interface NoteState {
  party: Party | null;
  /** What `…/creditable/{id}` said about the document being corrected (null until one is chosen). */
  original: Creditable | null;
  noteDate: string;
  /** "" = not chosen yet (the form asks for it; nothing is assumed). */
  reason: NoteReason | "";
  notes: string;
  lines: LineState[];
  /** LineState.key -> the line of the original it was copied from (to show "On the invoice: 2 Nos at ₹1,000"). */
  copiedFrom: Record<string, DocumentLine>;
}

export function emptyNote(party: Party | null = null): NoteState {
  return { party, original: null, noteDate: todayISO(), reason: "", notes: "", lines: [newLine()], copiedFrom: {} };
}

/** A note is dated today, unless the original is dated later (a note cannot come before the document it corrects). */
export function defaultNoteDate(originalDate: string): string {
  const today = todayISO();
  return originalDate > today ? originalDate : today;
}

/** One line of a stored document as an editable line. Every value is explicit, so every value is sent. */
function lineFrom(l: DocumentLine, item: Item | null): LineState {
  const percent = !isZeroText(l.discount_percent);
  return {
    key: nextKey(), item, description: l.description, hsn: l.hsn_sac ?? "", quantity: l.quantity, unit: l.unit, rate: l.rate,
    discountKind: percent ? "percent" : "amount",
    discount: percent ? l.discount_percent : isZeroText(l.discount_amount) ? "" : l.discount_amount,
    gst: l.gst_rate, pit: l.price_includes_tax, edited: { desc: true, hsn: true, unit: true, rate: true, gst: true, pit: true },
  };
}

/** The original's lines as the starting lines of the note. `items` holds the items that could be loaded AND are still active. */
export function linesFromOriginal(original: DocumentDetail, items: Map<string, Item>): Pick<NoteState, "lines" | "copiedFrom"> {
  const copiedFrom: Record<string, DocumentLine> = {};
  const lines = original.lines.map((l) => {
    const line = lineFrom(l, l.item_id ? items.get(l.item_id) ?? null : null);
    copiedFrom[line.key] = l;
    return line;
  });
  return { lines: lines.length ? lines : [newLine()], copiedFrom };
}

/** A new note, prefilled from the document it corrects. */
export function noteFromCreditable(c: Creditable, party: Party, items: Map<string, Item>): NoteState {
  return {
    party, original: c, noteDate: defaultNoteDate(c.original.invoice_date), reason: "", notes: "", ...linesFromOriginal(c.original, items),
  };
}

/** A saved draft note reopened. Everything stored is explicit, so it is all marked as edited. */
export function noteFromDraft(d: DocumentDetail, c: Creditable, party: Party, items: Map<string, Item>): NoteState {
  const lines = d.lines.map((l) => lineFrom(l, l.item_id ? items.get(l.item_id) ?? null : null));
  return {
    party, original: c, noteDate: d.invoice_date, reason: d.note_reason ?? "", notes: d.notes ?? "", lines: lines.length ? lines : [newLine()],
    copiedFrom: {},
  };
}

// ------------------------------------------------------------------------------------------------ payload
export interface BuiltNote {
  /** What the preview endpoint receives. */
  preview: DocumentInput;
  /** What a save sends (without `post`, which the caller sets). */
  save: DocumentInput;
  lineKeys: string[];
}

const nz = (v: string): string | undefined => (v.trim() === "" ? undefined : v.trim());

/** Null until there is enough to ask the server for totals: a party, the document being corrected, a date and one non-blank line. */
export function buildNotePayload(f: NoteState): BuiltNote | null {
  if (!f.party || !f.original || !f.noteDate) return null;
  const used = f.lines.filter((l) => !isBlankLine(l));
  if (used.length === 0) return null;
  const preview: DocumentInput = {
    party_id: f.party.id, invoice_date: f.noteDate, original_invoice_id: f.original.original.id, lines: used.map(lineInput),
  };
  if (f.reason) preview.note_reason = f.reason;
  const save: DocumentInput = { ...preview, notes: nz(f.notes) ?? null };
  return { preview, save, lineKeys: used.map((l) => l.key) };
}

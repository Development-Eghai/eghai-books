"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { AsyncCombobox, PartyPicker } from "@/components/books/shared";
import { NOTE_CONFIG, invalidateBooks, type NoteKind } from "@/components/books/documents/config";
import { DocumentLines } from "@/components/books/documents/LineTable";
import { TotalsPanel } from "@/components/books/documents/TotalsPanel";
import { usePreview } from "@/components/books/documents/usePreview";
import { fmtPct, fmtQty, fmtRate, isZeroText } from "@/components/books/documents/fmt";
import { isBlankLine, mapNoteErrors, MAX_LINES, newLine, NO_ERRORS, type LineState, type MappedErrors } from "@/components/books/documents/formModel";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Card, CardHeader, ConfirmDialog } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, get, post, put, useApi } from "@/lib/api";
import { tryPaise } from "@/lib/books/decimal";
import { COMMON_GST_RATES, NOTE_REASONS, type Creditable, type DocumentDetail, type DocumentSummary, type Party, type Unit } from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { buildNotePayload, defaultNoteDate, emptyNote, linesFromOriginal, type NoteState } from "./noteModel";
import { loadActiveItems } from "./useNoteItems";

interface Props {
  kind: NoteKind;
  mode: "create" | "edit";
  docId?: string;
  initial: NoteState;
}

interface SaveResult { key: string; errors: MappedErrors }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Create / edit-draft form for a credit note (against a sales invoice) or a debit note (against a purchase bill).
 * Pick the party, then the posted document it corrects: the lines are copied from that document and the user only reduces
 * quantities or removes lines. Every figure comes back from `POST .../preview`; the browser never works out tax.
 */
export function NoteForm({ kind, mode, docId, initial }: Props) {
  const cfg = NOTE_CONFIG[kind];
  const info = cfg.note!;
  const orig = info.original;
  const direction = cfg.direction;
  const verb = info.verb;
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { can, writable } = useWorkspace();
  const uid = useId();

  const [form, setForm] = useState<NoteState>(initial);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState<null | "draft" | "post">(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [saveResult, setSaveResult] = useState<SaveResult | null>(null);
  const [saveFailure, setSaveFailure] = useState<string | null>(null);
  const [loadingOriginal, setLoadingOriginal] = useState(false);
  const [originalError, setOriginalError] = useState<string | null>(null);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const pickSeq = useRef(0);

  const built = useMemo(() => buildNotePayload(form), [form]);
  const preview = usePreview(direction, built?.preview ?? null, built?.lineKeys ?? [], kind);
  const saveKey = built ? JSON.stringify(built.save) : "";
  const units = useApi<{ items: Unit[] }>("/app/units");

  // ---- permissions
  const canSaveDraft = writable && can(mode === "create" ? `${cfg.permission}:create` : `${cfg.permission}:edit`);
  const canPost = writable && can(`${cfg.permission}:create`) && (mode === "create" || can(`${cfg.permission}:edit`));
  const canPickOriginal = can(`${orig.permission}:view`);
  const editable = canSaveDraft;
  const creating = mode === "create";

  useEffect(() => {
    if (focusIdx === null) return;
    document.getElementById(`${uid}-l${focusIdx}-item`)?.focus();
    setFocusIdx(null);
  }, [focusIdx, uid]);

  // ---- choosing the party and the document it corrects
  function pickParty(p: Party | null) {
    pickSeq.current += 1; // a still-loading original of the previous party must not land
    setLoadingOriginal(false);
    setOriginalError(null);
    setForm((f) => (p?.id === f.party?.id ? f : { ...emptyNote(p), notes: f.notes }));
  }

  async function pickOriginal(s: DocumentSummary | null) {
    const seq = ++pickSeq.current;
    setOriginalError(null);
    if (!s) {
      setLoadingOriginal(false);
      setForm((f) => ({ ...f, original: null, lines: [newLine()], copiedFrom: {} }));
      return;
    }
    setLoadingOriginal(true);
    try {
      const c = await get<Creditable>(`${cfg.apiPath}/creditable/${s.id}`);
      const items = await loadActiveItems(c.original);
      if (seq !== pickSeq.current) return;
      setForm((f) => ({ ...f, original: c, noteDate: defaultNoteDate(c.original.invoice_date), ...linesFromOriginal(c.original, items) }));
    } catch (e) {
      if (seq !== pickSeq.current) return;
      setOriginalError(friendlyError(e).message);
    } finally {
      if (seq === pickSeq.current) setLoadingOriginal(false);
    }
  }

  const patch = (p: Partial<NoteState>) => setForm((f) => ({ ...f, ...p }));
  function addLine() {
    if (form.lines.length >= MAX_LINES) return;
    setForm((f) => ({ ...f, lines: [...f.lines, newLine()] }));
    setFocusIdx(form.lines.length);
  }
  const changeLine = (next: LineState) => setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.key === next.key ? next : l)) }));
  const removeLine = (key: string) => setForm((f) => (f.lines.length > 1 ? { ...f, lines: f.lines.filter((l) => l.key !== key) } : f));

  // ---- the original and what is left to credit
  const c = form.original;
  const origDoc = c?.original ?? null;
  const dateBeforeOriginal = !!origDoc && !!form.noteDate && form.noteDate < origDoc.invoice_date;
  const remainingP = c ? tryPaise(c.remaining) : null;
  const totalP = preview.data && !preview.stale ? tryPaise(preview.data.grand_total) : null;
  const overRemaining = remainingP !== null && totalP !== null && totalP > remainingP;
  const outstandingP = origDoc?.outstanding ? tryPaise(origDoc.outstanding) : null;
  const overOutstanding = outstandingP !== null && totalP !== null && totalP > outstandingP;

  // ---- errors: what the preview says now, plus what the last save said (until the form changes)
  const savedErrors = saveResult && saveResult.key === saveKey ? saveResult.errors : NO_ERRORS;
  const errors: MappedErrors = useMemo(() => {
    const pe = preview.errors;
    const lines: MappedErrors["lines"] = { ...pe.lines };
    for (const [k, v] of Object.entries(savedErrors.lines)) lines[k] = { ...lines[k], ...v };
    const formErrs = { ...pe.form, ...savedErrors.form };
    if (dateBeforeOriginal && origDoc) formErrs.invoice_date = `A note cannot be dated before the ${info.originalNoun} it corrects (${date(origDoc.invoice_date)}).`;
    if (attempted && !form.party) formErrs.party_id = `Choose a ${cfg.partyKind}.`;
    if (attempted && form.party && !form.original) formErrs.original_invoice_id = `Choose the ${info.originalNoun} this note corrects.`;
    if (attempted && !form.reason) formErrs.note_reason = "Choose why this note is being issued.";
    if (!form.noteDate) formErrs.invoice_date = "Enter the note date.";
    return { form: formErrs, lines, general: [...new Set([...pe.general, ...savedErrors.general])] };
  }, [preview.errors, savedErrors, dateBeforeOriginal, origDoc, attempted, form.party, form.original, form.reason, form.noteDate, info.originalNoun, cfg.partyKind]);

  const hasLines = form.lines.some((l) => !isBlankLine(l));
  const noLines = attempted && !!form.original && !hasLines;
  const hasLocalProblem = !form.party || !form.original || !form.noteDate || !form.reason || !built || dateBeforeOriginal;

  function focusFirstProblem() {
    const target = !form.party ? `${uid}-party` : !form.original ? `${uid}-original` : !form.noteDate ? `${uid}-date` : dateBeforeOriginal ? `${uid}-date`
      : !form.reason ? `${uid}-reason` : !hasLines ? `${uid}-l0-item` : null;
    requestAnimationFrame(() => (target ? document.getElementById(target) : null)?.focus() ?? alertRef.current?.focus());
  }

  async function submit(posting: boolean) {
    setAttempted(true);
    setSaveFailure(null);
    if (!built || hasLocalProblem) {
      setConfirmPost(false);
      focusFirstProblem();
      return;
    }
    setSaving(posting ? "post" : "draft");
    try {
      const body = { ...built.save, post: posting };
      const saved = creating ? await post<DocumentDetail>(cfg.apiPath, body) : await put<DocumentDetail>(`${cfg.apiPath}/${docId}`, body);
      await invalidateBooks();
      toast.success(posting ? `${cap(cfg.noun)}${saved.number ? ` ${saved.number}` : ""} posted.` : "Draft saved.");
      router.push(`${cfg.uiPath}/${saved.id}`);
    } catch (e) {
      setConfirmPost(false);
      if (e instanceof ApiError && e.status === 422) {
        setSaveResult({ key: saveKey, errors: mapNoteErrors(e.fields, built.lineKeys) });
        setSaveFailure("Please correct the highlighted fields.");
      } else {
        setSaveFailure(friendlyError(e).message);
        report(e);
      }
      requestAnimationFrame(() => alertRef.current?.focus());
    } finally {
      setSaving(null);
    }
  }

  function askPost() {
    setAttempted(true);
    if (hasLocalProblem) { focusFirstProblem(); return; }
    setConfirmPost(true);
  }

  const asideFor = (key: string) => {
    const o = form.copiedFrom[key];
    if (!o || !origDoc) return undefined;
    const fixedDiscount = isZeroText(o.discount_percent) && !isZeroText(o.discount_amount);
    return (
      <>
        On {origDoc.number ?? `the ${info.originalNoun}`}: {fmtQty(o.quantity)} {o.unit} at ₹{fmtRate(o.rate)}
        {!isZeroText(o.discount_percent) && <>, {fmtPct(o.discount_percent)} discount</>}.
        {fixedDiscount && <> It had a fixed discount of {money(o.discount_amount)} for that quantity: if you change the quantity, adjust the discount too.</>}
      </>
    );
  };

  const formLevelProblems = [...(saveFailure ? [saveFailure] : []), ...(errors.form.lines ? [errors.form.lines] : []), ...errors.general];
  const party = form.party;

  return (
    <div>
      <ReadOnlyNotice />
      <div ref={alertRef} tabIndex={-1} className="outline-none">
        {(formLevelProblems.length > 0 || noLines) && (
          <Alert tone="danger" title={creating ? `The ${cfg.noun} could not be saved yet` : "The changes could not be saved yet"} className="mb-4">
            <ul className="list-disc space-y-0.5 pl-5">
              {[...new Set(formLevelProblems)].map((m) => <li key={m}>{m}</li>)}
              {noLines && <li>Keep at least one line.</li>}
            </ul>
          </Alert>
        )}
      </div>

      <form onSubmit={(e) => e.preventDefault()} noValidate aria-label={creating ? cfg.newTitle : `Edit draft ${cfg.noun}`}>
        <fieldset disabled={!editable || saving !== null} className="min-w-0 space-y-5">
          <Card>
            <h2 className="mb-4 text-base font-semibold text-ink">Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <PartyPicker
                  id={`${uid}-party`} kind={cfg.partyKind} label={cfg.partyLabel} required value={form.party} onChange={pickParty} error={errors.form.party_id}
                  disabled={!creating}
                />
                {party && (
                  <p className="mt-1.5 text-xs text-muted">{[party.gstin, party.state_name].filter(Boolean).join(" · ") || "No GSTIN or state saved"}</p>
                )}
              </div>
              <div className="lg:col-span-6">
                {creating ? (
                  <AsyncCombobox<DocumentSummary>
                    id={`${uid}-original`} label={`${cap(info.originalNoun)} this note corrects`} required disabled={!form.party || !canPickOriginal}
                    placeholder={form.party ? `Search ${info.originalNoun}s of ${form.party.name}…` : `Choose the ${cfg.partyKind} first`}
                    path={orig.apiPath} params={{ status: "posted", party_id: form.party?.id }} value={origDoc} onChange={(s) => void pickOriginal(s)}
                    getKey={(d) => d.id} getLabel={(d) => d.number ?? "(no number)"}
                    getSub={(d) => `${date(d.invoice_date)} · total ${money(d.grand_total)}`} error={errors.form.original_invoice_id}
                    hint={form.party ? `Only posted ${orig.nounPlural} of this ${cfg.partyKind} are listed.` : undefined}
                  />
                ) : (
                  <div>
                    <p className="mb-1.5 text-sm font-medium text-ink">{cap(info.originalNoun)} this note corrects</p>
                    <p className="flex h-10 items-center rounded-md border border-line bg-canvas px-3 text-sm font-medium text-ink">{origDoc?.number ?? "—"}</p>
                  </div>
                )}
                {creating && !canPickOriginal && (
                  <p className="mt-1.5 text-xs text-muted">Your role cannot open {orig.nounPlural}, so the {info.originalNoun} cannot be chosen here.</p>
                )}
                {loadingOriginal && (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted" role="status">
                    <Loader2 size={12} className="animate-spin" aria-hidden /> Loading the {info.originalNoun} and its lines…
                  </p>
                )}
                {originalError && <p role="alert" className="mt-1.5 text-xs font-medium text-danger-600">{originalError}</p>}
              </div>

              {c && origDoc && (
                <div className="rounded-md border border-line bg-canvas/60 p-3 text-sm sm:col-span-2 lg:col-span-12" aria-live="polite">
                  <p className="text-ink">
                    <span className="font-semibold">{origDoc.number}</span> dated {date(origDoc.invoice_date)} · total <span className="num font-medium">{money(origDoc.grand_total)}</span>
                    {canPickOriginal && (
                      <> · <Link href={`${orig.uiPath}/${origDoc.id}`} target="_blank" rel="noopener" className="font-medium text-brand-700 underline underline-offset-2">
                        Open the {info.originalNoun} (new tab)
                      </Link></>
                    )}
                  </p>
                  <p className="mt-1 text-ink-soft">
                    Already {info.verbPast} <span className="num font-medium text-ink">{money(c.already_noted)}</span> - you can still {verb} up to{" "}
                    <span className="num font-semibold text-ink">{money(c.remaining)}</span>.
                  </p>
                  {origDoc.place_of_supply_name && (
                    <p className="mt-1 text-xs text-muted">
                      The note follows the place of supply ({origDoc.place_of_supply_name}) and GST registration of {origDoc.number}, so its tax matches.
                    </p>
                  )}
                  {remainingP !== null && remainingP <= 0n && (
                    <p className="mt-2 text-sm font-medium text-warn-600">Nothing is left to {verb} on this {info.originalNoun}: it has already been {info.verbPast} in full.</p>
                  )}
                </div>
              )}

              <Input
                id={`${uid}-date`} label={cfg.dateLabel} type="date" required className="lg:col-span-4" value={form.noteDate} error={errors.form.invoice_date}
                min={origDoc?.invoice_date} hint={origDoc ? `Not before ${date(origDoc.invoice_date)}, the date of the ${info.originalNoun}.` : undefined}
                onChange={(e) => patch({ noteDate: e.target.value })}
              />
              <Select
                id={`${uid}-reason`} label="Reason" required className="lg:col-span-4" value={form.reason} error={errors.form.note_reason}
                onChange={(e) => patch({ reason: e.target.value as NoteState["reason"] })}
              >
                <option value="">Choose a reason</option>
                {NOTE_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </Select>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Lines"
              description={`Copied from the ${info.originalNoun}. Lower the quantity or remove lines to ${verb} only part of it; change a rate to correct a price. Tax follows each line's GST rate.`}
              actions={<Button variant="secondary" size="sm" onClick={addLine} disabled={!form.original || form.lines.length >= MAX_LINES} icon={<Plus size={15} aria-hidden />}>Add line</Button>}
            />
            {!form.original ? (
              <p className="rounded-md border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                {form.party ? `Choose the ${info.originalNoun} above and its lines will appear here.` : `Choose the ${cfg.partyKind} and then the ${info.originalNoun} this note corrects.`}
              </p>
            ) : (
              <>
                <datalist id={`${uid}-units`}>{(units.data?.items ?? []).map((u) => <option key={u.symbol} value={u.symbol}>{u.name}</option>)}</datalist>
                <datalist id={`${uid}-rates`}>{COMMON_GST_RATES.map((r) => <option key={r} value={r} />)}</datalist>
                <DocumentLines
                  label="Note lines" lines={form.lines} direction={direction} uid={uid} errorsFor={(l) => errors.lines[l.key]} figuresFor={(l) => preview.figures[l.key]}
                  stale={preview.stale} unitsListId={`${uid}-units`} ratesListId={`${uid}-rates`} onChange={changeLine} onRemove={removeLine} onAddLine={addLine}
                  asideFor={(l) => asideFor(l.key)}
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <Button variant="secondary" size="sm" onClick={addLine} disabled={form.lines.length >= MAX_LINES} icon={<Plus size={15} aria-hidden />}>Add another line</Button>
                  <p className="text-xs text-muted">{form.lines.length} of {MAX_LINES} lines.</p>
                </div>
                <p className="mt-3 text-xs text-muted">The GST rate and HSN / SAC on each line are copied from the {info.originalNoun} and can be changed. eGhai Books does not check them against any government source.</p>
              </>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <Card className="space-y-4">
              <h2 className="text-base font-semibold text-ink">Notes</h2>
              <Textarea
                label="Notes" rows={3} maxLength={2000} value={form.notes} error={errors.form.notes} onChange={(e) => patch({ notes: e.target.value })}
                hint={direction === "sale" ? "Shown on the credit note." : "Kept with the debit note."}
              />
            </Card>
            <div className="space-y-3 lg:sticky lg:top-20 lg:self-start">
              <TotalsPanel direction={direction} preview={preview} hasParty={!!form.original} kind={kind} />
              {overRemaining && c && (
                <Alert tone="warning">
                  This note is for {money(preview.data?.grand_total)} but only {money(c.remaining)} of {origDoc?.number} can still be {info.verbPast}. Lower the quantities
                  or rates before posting; the server will refuse a note for more.
                </Alert>
              )}
            </div>
          </div>
        </fieldset>
      </form>

      <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6 print:hidden">
        {!canPost && writable && canSaveDraft && <p className="mr-auto text-xs text-muted">Your role can save drafts but not post {cfg.nounPlural}.</p>}
        {!writable && <p className="mr-auto text-xs text-muted">Saving is blocked while your subscription is read-only.</p>}
        <ButtonLink variant="secondary" href={!creating && docId ? `${cfg.uiPath}/${docId}` : cfg.uiPath}>Cancel</ButtonLink>
        <Button variant="secondary" loading={saving === "draft"} disabled={!canSaveDraft || saving !== null || loadingOriginal} onClick={() => void submit(false)}>Save draft</Button>
        <Button loading={saving === "post"} disabled={!canPost || saving !== null || loadingOriginal} onClick={askPost}>Save &amp; post</Button>
      </div>

      <ConfirmDialog
        open={confirmPost} title={`Post this ${cfg.noun}?`} confirmLabel="Save & post" loading={saving === "post"}
        message={
          <>
            <p>Posting assigns the note number and records it in your books. {info.postEffect}</p>
            {origDoc && overOutstanding && (
              <p className="mt-2">
                {direction === "sale"
                  ? `Anything beyond what is still unpaid on ${origDoc.number} stays on the customer's account as a credit.`
                  : `Anything beyond what is still unpaid on ${origDoc.number} stays on the supplier's account as an amount they owe you.`}
              </p>
            )}
            <p className="mt-2">A posted note cannot be edited; you can cancel it with a reason.</p>
            {preview.data && !preview.stale && <p className="mt-2">Total to be recorded: <strong className="num text-ink">{money(preview.data.grand_total)}</strong></p>}
          </>
        }
        onConfirm={() => void submit(true)} onCancel={() => setConfirmPost(false)}
      />
    </div>
  );
}

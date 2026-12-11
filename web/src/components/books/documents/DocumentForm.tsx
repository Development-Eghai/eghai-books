"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { friendlyError, useReportError } from "@/components/app/errors";
import { ReadOnlyNotice, useReference } from "@/components/app/helpers";
import type { GstList } from "@/components/app/types";
import { useWorkspace } from "@/components/app/workspace";
import { DrCrText, PartyPicker } from "@/components/books/shared";
import { money } from "@/lib/format";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Card, CardHeader, ConfirmDialog } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, put, useApi } from "@/lib/api";
import { GST_TREATMENT_LABEL, COMMON_GST_RATES, type DocDirection, type DocumentDetail, type Item, type Party, type Unit } from "@/lib/books/types";
import { nextValue } from "@/components/ui/stepper";
import { DOC_CONFIG, invalidateBooks, type DocConfig } from "./config";
import { DecimalField } from "./fields";
import {
  applyItem, buildPayload, dueFromCredit, isBlankLine, mapErrors, MAX_LINES, newLine, NO_ERRORS, type FormState, type LineState, type MappedErrors,
} from "./formModel";
import { DocumentLines } from "./LineTable";
import { ScanBox } from "./ScanBox";
import { QuickPartyModal } from "./QuickPartyModal";
import { TotalsPanel } from "./TotalsPanel";
import { usePreview } from "./usePreview";

interface Props {
  direction: DocDirection;
  mode: "create" | "edit";
  docId?: string;
  initial: FormState;
  /** Edit of a purchase draft: the saved total, used to keep a "total printed on the supplier's bill" that differed from the computed one. */
  initialGrandTotal?: string;
  /** Another document kind on the same form (quotations). Defaults to the invoice / bill of `direction`. */
  config?: DocConfig;
}

interface SaveResult { key: string; errors: MappedErrors }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Create / edit-draft form shared by sales invoices and purchase bills. It only collects inputs: every figure comes back from
 * `POST .../preview` (see `usePreview`) and the saved/posted document is computed again by the server.
 */
export function DocumentForm({ direction, mode, docId, initial, initialGrandTotal, config }: Props) {
  const cfg = config ?? DOC_CONFIG[direction];
  // a quotation: numbered when saved, never posted, and its second date is "valid until" (not set from the credit period)
  const quote = !!cfg.quote;
  const dueLabel = cfg.dueLabel ?? "Due date";
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const { can, writable, ws } = useWorkspace();
  const uid = useId();
  const { ref: reference } = useReference();

  const [form, setForm] = useState<FormState>(initial);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState<null | "draft" | "post">(null);
  const [confirmPost, setConfirmPost] = useState(false);
  const [saveResult, setSaveResult] = useState<SaveResult | null>(null);
  const [saveFailure, setSaveFailure] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const built = useMemo(() => buildPayload(form, direction), [form, direction]);
  const preview = usePreview(direction, built?.preview ?? null, built?.lineKeys ?? [], undefined, cfg.apiPath);
  const saveKey = built ? JSON.stringify(built.save) : "";

  // ---- reference data
  const units = useApi<{ items: Unit[] }>("/app/units");
  const regs = useApi<GstList>(direction === "sale" && ws.company?.gst_registered && can("gst_settings:view") ? "/app/gst-registrations" : null);
  const activeRegs = (regs.data?.items ?? []).filter((r) => r.status === "active");
  const states = useMemo(() => (reference ? [...reference.states].sort((a, b) => a.name.localeCompare(b.name)) : []), [reference]);

  // ---- permissions
  const canSaveDraft = writable && can(mode === "create" ? `${cfg.permission}:create` : `${cfg.permission}:edit`);
  const canPost = writable && can(`${cfg.permission}:create`) && (mode === "create" || can(`${cfg.permission}:edit`));
  const canAddParty = writable && can(`${cfg.partyKind}:create`);
  const editable = canSaveDraft;

  // ---- keep a supplier's printed total that differed from the computed one when a purchase draft is reopened
  const billTotalChecked = useRef(false);
  useEffect(() => {
    if (billTotalChecked.current || mode !== "edit" || direction !== "purchase" || !initialGrandTotal) return;
    if (preview.idle || preview.stale || !preview.data) return;
    billTotalChecked.current = true;
    if (preview.data.grand_total !== initialGrandTotal) setForm((f) => (f.billTotal === "" ? { ...f, billTotal: initialGrandTotal } : f));
  }, [mode, direction, initialGrandTotal, preview.idle, preview.stale, preview.data]);

  // ---- focus the item field of a newly added line
  useEffect(() => {
    if (focusIdx === null) return;
    document.getElementById(`${uid}-l${focusIdx}-item`)?.focus();
    setFocusIdx(null);
  }, [focusIdx, uid]);

  // ---- form updates
  const patch = (p: Partial<FormState>) => setForm((f) => ({ ...f, ...p }));
  function pickParty(p: Party | null) {
    setForm((f) => ({
      ...f, party: p, placeOfSupply: p?.id === f.party?.id ? f.placeOfSupply : "",
      dueDate: quote || f.dueTouched ? f.dueDate : dueFromCredit(p, f.invoiceDate),
    }));
  }
  function setInvoiceDate(v: string) {
    setForm((f) => ({ ...f, invoiceDate: v, dueDate: quote || f.dueTouched ? f.dueDate : dueFromCredit(f.party, v) }));
  }
  function addLine() {
    if (form.lines.length >= MAX_LINES) return;
    setForm((f) => ({ ...f, lines: [...f.lines, newLine()] }));
    setFocusIdx(form.lines.length);
  }
  const changeLine = (next: LineState) => setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.key === next.key ? next : l)) }));
  /** A scanned item: one more of it if it is already on a line, else it fills the empty last line or gets a new one. */
  const addScanned = (item: Item): string | null => {
    const lines = form.lines;
    const same = lines.find((l) => l.item?.id === item.id);
    let next: LineState[] | null = null;
    let qty = "1";
    if (same) {
      qty = nextValue(same.quantity || "0", 1, false, { step: 1, min: 0 }) ?? same.quantity;
      next = lines.map((l) => (l.key === same.key ? { ...l, quantity: qty } : l));
    } else if (lines.length > 0 && isBlankLine(lines[lines.length - 1])) {
      next = [...lines.slice(0, -1), applyItem(lines[lines.length - 1], item, direction)];
    } else if (lines.length < MAX_LINES) {
      next = [...lines, applyItem(newLine(), item, direction)];
    }
    if (!next) return null;
    setForm((f) => ({ ...f, lines: next }));
    const stock = item.kind === "product" && item.stock_qty != null ? ` · ${item.stock_qty} ${item.unit} in stock` : "";
    return `${item.name}: quantity ${qty}${stock}`;
  };
  const removeLine = (key: string) => setForm((f) => (f.lines.length > 1 ? { ...f, lines: f.lines.filter((l) => l.key !== key) } : f));

  // ---- errors: what the preview says now, plus what the last save said (until the form changes)
  const dueBeforeInvoice = !!form.dueDate && !!form.invoiceDate && form.dueDate < form.invoiceDate;
  const savedErrors = saveResult && saveResult.key === saveKey ? saveResult.errors : NO_ERRORS;
  const errors: MappedErrors = useMemo(() => {
    const pe = preview.errors;
    const lines: MappedErrors["lines"] = { ...pe.lines };
    for (const [k, v] of Object.entries(savedErrors.lines)) lines[k] = { ...lines[k], ...v };
    const formErrs = { ...pe.form, ...savedErrors.form };
    if (dueBeforeInvoice) formErrs.due_date = `The ${dueLabel.toLowerCase()} date cannot be before the ${cfg.dateLabel.toLowerCase()}.`;
    if (attempted && !form.party) formErrs.party_id = `Choose a ${cfg.partyKind}.`;
    if (!form.invoiceDate) formErrs.invoice_date = `Enter the ${cfg.dateLabel.toLowerCase()}.`;
    return { form: formErrs, lines, general: [...new Set([...pe.general, ...savedErrors.general])] };
  }, [preview.errors, savedErrors, dueBeforeInvoice, attempted, form.party, form.invoiceDate, cfg.partyKind, cfg.dateLabel, dueLabel]);

  const hasLines = form.lines.some((l) => !isBlankLine(l));
  const noLines = attempted && !hasLines;
  const hasLocalProblem = !form.party || !form.invoiceDate || !built || dueBeforeInvoice;

  /** Move the keyboard to the first thing that needs fixing (the alert above also lists it). */
  function focusFirstProblem() {
    const target = !form.party ? `${uid}-party` : !form.invoiceDate ? `${uid}-date` : dueBeforeInvoice ? `${uid}-due` : !hasLines ? `${uid}-l0-item` : null;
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
      const saved = mode === "create"
        ? await post<DocumentDetail>(cfg.apiPath, body)
        : await put<DocumentDetail>(`${cfg.apiPath}/${docId}`, body);
      await invalidateBooks();
      toast.success(posting ? `${cap(cfg.noun)}${saved.number ? ` ${saved.number}` : ""} posted.` : quote ? `${cap(cfg.noun)} ${saved.number ?? ""} saved.` : "Draft saved.");
      router.push(`${cfg.uiPath}/${saved.id}`);
    } catch (e) {
      setConfirmPost(false);
      if (e instanceof ApiError && e.status === 422) {
        setSaveResult({ key: saveKey, errors: mapErrors(e.fields, built.lineKeys) });
        setSaveFailure("Please correct the highlighted fields.");
      } else {
        const f = friendlyError(e);
        setSaveFailure(f.message);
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

  const party = form.party;
  const partyHint = party && (
    <p className="mt-1.5 text-xs text-muted">
      {[GST_TREATMENT_LABEL[party.gst_treatment], party.gstin, party.state_name ?? "State not set"].filter(Boolean).join(" · ")}
      {party.credit_period_days !== null && <> · Credit period {party.credit_period_days} days</>}
      {party.balance && (
        <> · {direction === "sale" ? "Owes you" : "You owe"} <DrCrText value={party.balance} className="font-medium text-ink-soft" /></>
      )}
    </p>
  );
  const stateWarning = direction === "sale" && party && !party.state_code && !form.placeOfSupply && preview.data?.charge_gst === true;

  const formLevelProblems = [...(saveFailure ? [saveFailure] : []), ...errors.general];

  return (
    <div>
      <ReadOnlyNotice />
      <div ref={alertRef} tabIndex={-1} className="outline-none">
        {(formLevelProblems.length > 0 || noLines) && (
          <Alert tone="danger" title={mode === "create" ? "The document could not be saved yet" : "The changes could not be saved yet"} className="mb-4">
            <ul className="list-disc space-y-0.5 pl-5">
              {[...new Set(formLevelProblems)].map((m) => <li key={m}>{m}</li>)}
              {noLines && <li>Add at least one line with an item or a description.</li>}
            </ul>
          </Alert>
        )}
      </div>

      <form onSubmit={(e) => e.preventDefault()} noValidate aria-label={mode === "create" ? cfg.newTitle : quote ? `Edit ${cfg.noun}` : `Edit draft ${cfg.noun}`}>
        <fieldset disabled={!editable || saving !== null} className="min-w-0 space-y-5">
          <Card>
            <h2 className="mb-4 text-base font-semibold text-ink">Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
              <div className="sm:col-span-2 lg:col-span-6">
                <PartyPicker
                  key={pickerKey} id={`${uid}-party`} kind={cfg.partyKind} label={cfg.partyLabel} required value={form.party} onChange={pickParty} error={errors.form.party_id}
                  footer={canAddParty ? (
                    <button type="button" className="font-medium text-brand-700 underline-offset-2 hover:underline" onClick={() => setQuickOpen(true)}>
                      + Add new {cfg.partyKind}
                    </button>
                  ) : undefined}
                />
                {partyHint}
              </div>
              <Input
                id={`${uid}-date`} label={cfg.dateLabel} type="date" required className="lg:col-span-3" value={form.invoiceDate} error={errors.form.invoice_date}
                onChange={(e) => setInvoiceDate(e.target.value)}
              />
              <Input
                id={`${uid}-due`} label={dueLabel} type="date" className="lg:col-span-3" value={form.dueDate} min={form.invoiceDate || undefined} error={errors.form.due_date}
                hint={quote ? "Optional. The last day these prices are offered."
                  : form.party && form.party.credit_period_days !== null && !form.dueTouched ? `Set from the credit period (${form.party.credit_period_days} days).` : "Optional."}
                onChange={(e) => patch({ dueDate: e.target.value, dueTouched: true })}
              />
              <Input
                label={cfg.referenceLabel} className="sm:col-span-2 lg:col-span-4" maxLength={60} value={form.reference} error={errors.form.reference_no}
                hint={cfg.referenceHint} onChange={(e) => patch({ reference: e.target.value })}
              />
              {direction === "sale" && (
                <Select
                  label="Place of supply" className="lg:col-span-4" value={form.placeOfSupply} error={errors.form.place_of_supply}
                  hint="Leave as the default unless the sale is delivered to a different state."
                  onChange={(e) => patch({ placeOfSupply: e.target.value })}
                >
                  <option value="">{party?.state_name ? `Customer's state (${party.state_name})` : "Customer's state (default)"}</option>
                  {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                </Select>
              )}
              {direction === "sale" && activeRegs.length > 1 && (
                <Select
                  label="GST registration" className="lg:col-span-4" value={form.gstRegistrationId} error={errors.form.gst_registration_id}
                  hint="Which of your registrations issues this invoice."
                  onChange={(e) => patch({ gstRegistrationId: e.target.value })}
                >
                  <option value="">Default registration</option>
                  {activeRegs.map((r) => <option key={r.id} value={r.id}>{[r.gstin, r.state_name].filter(Boolean).join(" · ")}{r.is_default ? " (default)" : ""}</option>)}
                </Select>
              )}
            </div>
            {stateWarning && (
              <Alert tone="warning" className="mt-4">
                {party?.name} has no state saved, so the place of supply defaults to your own state and tax is charged as within the state.
                Choose the place of supply above if this sale is to another state.
              </Alert>
            )}
            {errors.form.gst_registration_id && !(direction === "sale" && activeRegs.length > 1) && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger-600">{errors.form.gst_registration_id}</p>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-base font-semibold text-ink">Items</h2>
              <p className="text-xs text-muted">Pick an item to fill in its HSN, unit, rate and GST, or type a description for a one-off line.</p>
            </div>
            <ScanBox id={`${uid}-scan`} onItem={addScanned} />
            <datalist id={`${uid}-units`}>{(units.data?.items ?? []).map((u) => <option key={u.symbol} value={u.symbol}>{u.name}</option>)}</datalist>
            <datalist id={`${uid}-rates`}>{COMMON_GST_RATES.map((r) => <option key={r} value={r} />)}</datalist>
            <DocumentLines
              label="Document lines" lines={form.lines} direction={direction} uid={uid} errorsFor={(l) => errors.lines[l.key]} figuresFor={(l) => preview.figures[l.key]}
              stale={preview.stale} unitsListId={`${uid}-units`} ratesListId={`${uid}-rates`} onChange={changeLine} onRemove={removeLine} onAddLine={addLine}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <Button variant="secondary" size="sm" onClick={addLine} disabled={form.lines.length >= MAX_LINES} icon={<Plus size={15} aria-hidden />}>Add line</Button>
              <p className="text-xs text-muted">{form.lines.length} of {MAX_LINES} lines · press Enter in GST % of the last line to add one.</p>
            </div>
            <p className="mt-2 text-xs text-muted">GST rate and HSN / SAC are what you or the item master say; eGhai Books does not check them against any government source.</p>
          </Card>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <Card className="space-y-4">
              <h2 className="text-base font-semibold text-ink">Notes and terms</h2>
              {direction === "purchase" && (
                <DecimalField
                  label="Total as printed on the supplier's bill" decimals={2} value={form.billTotal} placeholder="Optional" error={errors.form.bill_total}
                  hint="Only if it differs slightly from the total shown on the right because of rounding. The server accepts up to ₹1 of difference and keeps your figure."
                  onChange={(v) => patch({ billTotal: v })}
                />
              )}
              <Textarea label="Notes" rows={3} maxLength={2000} value={form.notes} error={errors.form.notes} onChange={(e) => patch({ notes: e.target.value })}
                hint={quote ? "Shown on the quotation." : direction === "sale" ? "Shown on the invoice." : "Kept with the bill."} />
              <Textarea label="Terms" rows={3} maxLength={2000} value={form.terms} error={errors.form.terms} onChange={(e) => patch({ terms: e.target.value })}
                hint={quote ? "Validity, delivery and payment terms shown on the quotation." : direction === "sale" ? "Payment and delivery terms shown on the invoice." : undefined} />
            </Card>
            <div className="lg:sticky lg:top-20 lg:self-start">
              <TotalsPanel direction={direction} preview={preview} hasParty={!!form.party} />
            </div>
          </div>
        </fieldset>
      </form>

      <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6 print:hidden">
        {!quote && !canPost && writable && canSaveDraft && <p className="mr-auto text-xs text-muted">Your role can save drafts but not post documents.</p>}
        {!writable && <p className="mr-auto text-xs text-muted">Saving is blocked while your subscription is read-only.</p>}
        <ButtonLink variant="secondary" href={mode === "edit" && docId ? `${cfg.uiPath}/${docId}` : cfg.uiPath}>Cancel</ButtonLink>
        {quote ? (
          <Button loading={saving === "draft"} disabled={!canSaveDraft || saving !== null} onClick={() => void submit(false)}>Save {cfg.noun}</Button>
        ) : (
          <>
            <Button variant="secondary" loading={saving === "draft"} disabled={!canSaveDraft || saving !== null} onClick={() => void submit(false)}>Save draft</Button>
            <Button loading={saving === "post"} disabled={!canPost || saving !== null} onClick={askPost}>Save &amp; post</Button>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmPost} title={`Post this ${cfg.noun}?`} confirmLabel="Save & post" loading={saving === "post"}
        message={
          <>
            <p>Posting assigns the {cfg.noun} number and records it in your books. A posted document cannot be edited - you can cancel it with a reason.</p>
            {preview.data && !preview.stale && <p className="mt-2">Total to be recorded: <strong className="num text-ink">{money(preview.data.grand_total)}</strong></p>}
          </>
        }
        onConfirm={() => void submit(true)} onCancel={() => setConfirmPost(false)}
      />

      {canAddParty && (
        <QuickPartyModal
          kind={cfg.partyKind} open={quickOpen} onClose={() => { setQuickOpen(false); setPickerKey((k) => k + 1); }}
          onCreated={(p) => { pickParty(p); setPickerKey((k) => k + 1); setQuickOpen(false); }}
        />
      )}
    </div>
  );
}


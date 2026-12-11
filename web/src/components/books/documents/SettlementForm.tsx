"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { DrCrText, LedgerPicker, PartyPicker, todayISO } from "@/components/books/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, RadioGroup, Select } from "@/components/ui/form";
import { Alert, Card, EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { cmpMoney, fromPaise, sumPaise, toPaise, tryPaise } from "@/lib/books/decimal";
import {
  PAYMENT_MODES, type DocumentSummary, type Ledger, type Page, type Party, type SettlementInput, type VoucherDetail,
} from "@/lib/books/types";
import { date, money } from "@/lib/format";
import { invalidateBooks, SETTLE_CONFIG } from "./config";
import { DecimalField } from "./fields";
import { friendlyFieldMessage } from "./fmt";

type AllocMode = "auto" | "manual";

interface Props {
  kind: "receipt" | "payment";
  initialParty: Party | null;
  /** `?invoice=<id>`: start with this document chosen and fully applied. */
  initialDocId: string | null;
}

const FIELD_KEYS = ["party_id", "voucher_date", "amount", "account_ledger_id", "mode", "reference", "narration", "allocations"];

/** "5." (still being typed) counts as "5". */
const tidy = (v: string | undefined) => (v ?? "").replace(/\.$/, "");

/** Oldest first, by due date then document date: the order the server's "apply to oldest first" uses. */
function byAge(a: DocumentSummary, b: DocumentSummary): number {
  return (a.due_date ?? a.invoice_date).localeCompare(b.due_date ?? b.invoice_date) || a.invoice_date.localeCompare(b.invoice_date) || (a.number ?? "").localeCompare(b.number ?? "");
}

/**
 * Record a customer receipt or a supplier payment, applying it to the party's open documents.
 * Allocation totals use exact paise arithmetic (lib/books/decimal); the server re-validates everything.
 */
export function SettlementForm({ kind, initialParty, initialDocId }: Props) {
  const cfg = SETTLE_CONFIG[kind];
  const router = useRouter();
  const toast = useToast();
  const { can, writable } = useWorkspace();

  const [party, setParty] = useState<Party | null>(initialParty);
  const [voucherDate, setVoucherDate] = useState(todayISO());
  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [ledgerTouched, setLedgerTouched] = useState(false);
  const [mode, setMode] = useState<SettlementInput["mode"]>("cash");
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");
  const [allocMode, setAllocMode] = useState<AllocMode>(initialDocId ? "manual" : "auto");
  const [rows, setRows] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  // ---- the party's open documents (posted, outstanding > 0)
  const docsQ = useApi<Page<DocumentSummary>>(party ? cfg.doc.apiPath : null, { params: { status: "posted", party_id: party?.id, limit: 200 } });
  const open = useMemo(
    () => (docsQ.data?.items ?? []).filter((d) => d.outstanding !== null && d.outstanding !== "0.00" && cmpMoney(d.outstanding, "0") > 0).sort(byAge),
    [docsQ.data],
  );
  const moreThanLoaded = (docsQ.data?.total ?? 0) > (docsQ.data?.items.length ?? 0);

  // ---- `?invoice=` pre-selects that document, fully applied (once, when the list has loaded)
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || !initialDocId || !docsQ.data) return;
    preselected.current = true;
    const d = open.find((x) => x.id === initialDocId);
    if (d && d.outstanding) { setAllocMode("manual"); setRows({ [d.id]: d.outstanding }); }
    else setAllocMode("auto");
  }, [initialDocId, docsQ.data, open]);

  // ---- cash / bank accounts: preselect the only one; explain where bank accounts come from
  const cashQ = useApi<Page<Ledger>>("/app/ledgers", { params: { cash_bank: true, include_parties: false, active: true, limit: 100 } });
  const onlyAccount = cashQ.data && cashQ.data.items.length === 1 ? cashQ.data.items[0] : null;
  const effectiveLedger = ledger ?? (ledgerTouched ? null : onlyAccount);
  const noBank = !!cashQ.data && cashQ.data.items.length <= 1;

  // ---- figures (exact paise)
  const allocated = sumPaise(Object.values(rows).map(tidy));
  const typedAmount = amountTouched ? amount : allocMode === "manual" && allocated > 0n ? fromPaise(allocated) : amount;
  const amountText = tidy(typedAmount);
  const amountPaise = tryPaise(amountText) ?? 0n;
  const totalOutstanding = sumPaise(open.map((d) => d.outstanding));
  const appliedPaise = allocMode === "manual" ? allocated : amountPaise < totalOutstanding ? amountPaise : totalOutstanding;
  const keptPaise = amountPaise - appliedPaise;
  const overApplied = allocMode === "manual" && allocated > amountPaise;

  const rowError = (d: DocumentSummary): string | undefined => {
    const v = tidy(rows[d.id]);
    if (!v) return errors[`doc:${d.id}`];
    const p = tryPaise(v);
    if (p === null) return "Enter an amount like 500.00.";
    if (d.outstanding && p > toPaise(d.outstanding)) return `Only ${money(d.outstanding)} is still due.`;
    return errors[`doc:${d.id}`];
  };
  const rowProblem = open.some((d) => {
    const v = tidy(rows[d.id]);
    if (!v) return false;
    const p = tryPaise(v);
    return p === null || (!!d.outstanding && p > toPaise(d.outstanding));
  });

  const clearErr = (...keys: string[]) => setErrors((e) => { const n = { ...e }; keys.forEach((k) => delete n[k]); return n; });
  const canRecord = writable && can(`${cfg.permission}:create`);

  function pickParty(p: Party | null) {
    setParty(p);
    setRows({});
    clearErr("party_id", "allocations");
    if (p?.id !== party?.id) setAllocMode("auto");
  }

  async function submit() {
    setAttempted(true);
    setGeneral(null);
    const local: Record<string, string> = {};
    if (!party) local.party_id = `Choose a ${cfg.partyKind}.`;
    if (amountPaise <= 0n) local.amount = "Enter an amount greater than zero.";
    if (!effectiveLedger) local.account_ledger_id = "Choose a cash or bank account.";
    if (!voucherDate) local.voucher_date = "Enter the date.";
    if (overApplied) local.allocations = "The documents add up to more than the amount. Raise the amount or reduce what you apply.";
    if (rowProblem) local.allocations = "Fix the amounts marked in the list of documents.";
    setErrors(local);
    if (Object.keys(local).length || !party || !effectiveLedger) { summaryRef.current?.focus(); return; }

    const body: SettlementInput = {
      party_id: party.id, voucher_date: voucherDate, amount: amountText, account_ledger_id: effectiveLedger.id, mode,
      reference: reference.trim() || null, narration: narration.trim() || null,
    };
    const sentDocs: string[] = [];
    if (allocMode === "auto") body.auto_allocate = true;
    else {
      body.allocations = open.filter((d) => tidy(rows[d.id]) && tryPaise(tidy(rows[d.id])) !== 0n)
        .map((d) => { sentDocs.push(d.id); return { invoice_id: d.id, amount: tidy(rows[d.id]) }; });
    }
    setSaving(true);
    try {
      const saved = await post<VoucherDetail>(cfg.apiPath, body);
      await invalidateBooks();
      toast.success(`${cfg.noun === "receipt" ? "Receipt" : "Payment"} ${saved.number} recorded.`);
      router.push(`${cfg.uiPath}/${saved.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const mapped: Record<string, string> = {};
        const rest: string[] = [];
        for (const [k, v] of Object.entries(e.fields)) {
          const msg = friendlyFieldMessage(k, v);
          const m = /^allocations\.(\d+)(?:\.(.+))?$/.exec(k);
          if (m && sentDocs[Number(m[1])]) mapped[`doc:${sentDocs[Number(m[1])]}`] = msg;
          else if (FIELD_KEYS.includes(k)) mapped[k] = msg;
          else rest.push(msg);
        }
        setErrors(mapped);
        setGeneral(rest.length ? rest.join(" ") : "Please correct the highlighted fields.");
      } else {
        setGeneral(friendlyError(e).message);
      }
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally {
      setSaving(false);
    }
  }

  const problems = attempted ? Object.entries(errors).filter(([k]) => !k.startsWith("doc:")) : [];
  const disabled = !canRecord || saving;
  const partyNoun = cfg.partyKind;

  return (
    <div>
      <ReadOnlyNotice />
      <div ref={summaryRef} tabIndex={-1} className="outline-none">
        {(general || problems.length > 0) && (
          <Alert tone="danger" title="This could not be recorded yet" className="mb-4">
            <ul className="list-disc space-y-0.5 pl-5">
              {general && <li>{general}</li>}
              {problems.map(([k, m]) => <li key={k}>{m}</li>)}
            </ul>
          </Alert>
        )}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate aria-label={cfg.newTitle}>
        <fieldset disabled={disabled} className="min-w-0 space-y-5">
          <Card>
            <h2 className="mb-4 text-base font-semibold text-ink">Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
              <div className="sm:col-span-2 lg:col-span-6">
                <PartyPicker kind={cfg.partyKind} label={cfg.partyLabel} required value={party} onChange={pickParty} error={errors.party_id} />
                {party?.balance && (
                  <p className="mt-1.5 text-xs text-muted">
                    {kind === "receipt" ? "Currently owes you" : "You currently owe"} <DrCrText value={party.balance} className="font-medium text-ink-soft" />
                  </p>
                )}
              </div>
              <Input label="Date" type="date" required className="lg:col-span-3" value={voucherDate} error={errors.voucher_date}
                onChange={(e) => { setVoucherDate(e.target.value); clearErr("voucher_date"); }} />
              <DecimalField
                label={cfg.amountLabel} required className="lg:col-span-3" decimals={2} value={typedAmount} error={errors.amount} placeholder="0.00"
                onChange={(v) => { setAmount(v); setAmountTouched(true); clearErr("amount", "allocations"); }}
              />
              <div className="sm:col-span-2 lg:col-span-6">
                <LedgerPicker
                  cashBank label={cfg.accountLabel} required value={effectiveLedger} error={errors.account_ledger_id}
                  onChange={(l) => { setLedger(l); setLedgerTouched(true); clearErr("account_ledger_id"); }}
                />
                {!errors.account_ledger_id && <p className="mt-1.5 text-xs text-muted">{cfg.accountHint}</p>}
                {noBank && (
                  <p className="mt-1.5 text-xs text-muted">
                    Only the standard Cash account exists so far. To use a bank account, add it under{" "}
                    <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Accounting &gt; Ledgers</Link> (group: Bank Accounts) first.
                  </p>
                )}
              </div>
              <Select label="Mode" className="lg:col-span-3" value={mode} error={errors.mode} onChange={(e) => setMode(e.target.value as SettlementInput["mode"])}>
                {PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </Select>
              <Input label="Reference" className="lg:col-span-3" maxLength={60} value={reference} error={errors.reference} placeholder="Cheque / UTR / transaction no."
                onChange={(e) => setReference(e.target.value)} />
              <Input label="Narration" className="sm:col-span-2 lg:col-span-12" maxLength={500} value={narration} error={errors.narration}
                hint="Optional. If left empty a description is written for you." onChange={(e) => setNarration(e.target.value)} />
            </div>
          </Card>

          <Card>
            <h2 className="mb-1 text-base font-semibold text-ink">Apply to {cfg.docsPlural}</h2>
            {!party ? (
              <p className="text-sm text-muted">Choose a {partyNoun} to see their open {cfg.docsPlural}.</p>
            ) : docsQ.isLoading ? (
              <p className="text-sm text-muted" role="status">Loading open {cfg.docsPlural}…</p>
            ) : docsQ.error ? (
              <Alert tone="warning" title={`The open ${cfg.docsPlural} could not be loaded`}>
                {friendlyError(docsQ.error).message} You can still record the {cfg.noun}: choose &ldquo;Apply to oldest first&rdquo; and the server matches it to their open {cfg.docsPlural}, or leave it on account.
              </Alert>
            ) : open.length === 0 ? (
              <EmptyState
                title={`No open ${cfg.docsPlural} for ${party.name}`}
                description={`Nothing is waiting to be ${kind === "receipt" ? "collected" : "paid"}, so the whole amount will be kept on the ${partyNoun}'s account as an advance.`}
              />
            ) : (
              <>
                <p className="mb-3 text-sm text-muted">{open.length} open {open.length === 1 ? cfg.docsPlural.slice(0, -1) : cfg.docsPlural}, {money(fromPaise(totalOutstanding))} outstanding in total.</p>
                <RadioGroup<AllocMode>
                  name="alloc-mode" value={allocMode} onChange={(v) => { setAllocMode(v); clearErr("allocations"); }} className="mb-4"
                  options={[
                    { value: "auto", label: "Apply to oldest first", hint: "The server settles the earliest due documents first." },
                    { value: "manual", label: "Choose documents", hint: "Decide how much goes to each one." },
                  ]}
                />
                {allocMode === "manual" ? (
                  <>
                    <TableWrap>
                      <Table>
                        <thead><tr><Th>Document</Th><Th>Date</Th><Th>Due</Th><Th align="right">Outstanding</Th><Th align="right">Apply now</Th><Th><span className="sr-only">Fill</span></Th></tr></thead>
                        <tbody>
                          {open.map((d) => {
                            const err = rowError(d);
                            return (
                              <tr key={d.id}>
                                <Td>
                                  <Link href={`${cfg.doc.uiPath}/${d.id}`} target="_blank" className="font-medium text-brand-700 underline-offset-2 hover:underline">{d.number}</Link>
                                  {d.reference_no && <span className="block text-xs text-muted">{d.reference_no}</span>}
                                </Td>
                                <Td className="whitespace-nowrap">{date(d.invoice_date)}</Td>
                                <Td className="whitespace-nowrap">{d.due_date ? date(d.due_date) : "—"}{d.overdue && <span className="ml-1 text-xs font-medium text-danger-700">overdue</span>}</Td>
                                <Td align="right" num>{money(d.outstanding)}</Td>
                                <Td align="right" className="w-40">
                                  <DecimalField
                                    aria-label={`Amount to apply to ${d.number}`} decimals={2} value={rows[d.id] ?? ""} placeholder="0.00" error={err}
                                    onChange={(v) => { setRows((r) => ({ ...r, [d.id]: v })); clearErr(`doc:${d.id}`, "allocations"); }}
                                  />
                                </Td>
                                <Td>
                                  <Button size="sm" variant="secondary" onClick={() => { if (d.outstanding) setRows((r) => ({ ...r, [d.id]: d.outstanding as string })); clearErr(`doc:${d.id}`, "allocations"); }}
                                    aria-label={`Apply the full ${money(d.outstanding)} to ${d.number}`}>Full</Button>
                                </Td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </TableWrap>
                    {moreThanLoaded && <p className="mt-2 text-xs text-muted">Only the first {open.length} open {cfg.docsPlural} are listed. Use &ldquo;Apply to oldest first&rdquo; to cover the rest.</p>}
                  </>
                ) : (
                  <p className="text-sm text-ink-soft">The amount is applied to the oldest open {cfg.docsPlural} first, by due date, until it runs out.</p>
                )}
              </>
            )}

            <dl className="mt-4 grid gap-3 rounded-md border border-line-soft bg-canvas/60 p-3 text-sm sm:grid-cols-3" aria-live="polite">
              <div><dt className="text-xs uppercase tracking-wide text-muted">Amount</dt><dd className="num mt-0.5 text-base font-semibold">{money(fromPaise(amountPaise))}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-muted">Applied to {cfg.docsPlural}</dt><dd className="num mt-0.5 text-base font-semibold">{money(fromPaise(appliedPaise))}</dd></div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted">Unallocated (kept on account)</dt>
                <dd className={`num mt-0.5 text-base font-semibold ${keptPaise < 0n ? "text-danger-700" : ""}`}>{money(fromPaise(keptPaise))}</dd>
              </div>
            </dl>
            {keptPaise < 0n && <p role="alert" className="mt-2 text-xs font-medium text-danger-600">The documents add up to more than the amount. Raise the amount or reduce what you apply.</p>}
            <p className="mt-2 text-xs text-muted">
              Whatever is not applied to a document stays on the {partyNoun}&apos;s account as an advance: it is recorded against their ledger but not matched to any {cfg.docsPlural.slice(0, -1)}.
            </p>
          </Card>
        </fieldset>

        <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          {!writable && <p className="mr-auto text-xs text-muted">Recording is blocked while your subscription is read-only.</p>}
          <ButtonLink variant="secondary" href={cfg.uiPath}>Cancel</ButtonLink>
          <Button type="submit" loading={saving} disabled={!canRecord}>{kind === "receipt" ? "Record receipt" : "Record payment"}</Button>
        </div>
      </form>
    </div>
  );
}

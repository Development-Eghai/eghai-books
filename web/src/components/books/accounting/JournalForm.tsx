"use client";

import clsx from "clsx";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Alert, Card, PageHeader } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, RadioGroup, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { ApiError, post } from "@/lib/api";
import { fromPaise, sumPaise, tryPaise } from "@/lib/books/decimal";
import type { Ledger, VoucherDetail } from "@/lib/books/types";
import { LedgerPicker, MoneyInput, todayISO } from "@/components/books/shared";
import { fmtMoney, isISODate } from "@/components/books/reports/format";
import { refreshAfterPosting } from "./voucher-meta";

type Kind = "journal" | "contra";
interface Line { key: number; ledger: Ledger | null; debit: string; credit: string }

const MAX_LINES = 200;
const blank = (key: number): Line => ({ key, ledger: null, debit: "", credit: "" });

/** Positive paise for an amount string; 0n when empty / zero / not a number yet. */
const amt = (v: string): bigint => tryPaise(v) ?? 0n;

function Inner() {
  const { writable } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const sp = useSearchParams();
  const initialKind: Kind = sp.get("type") === "contra" ? "contra" : "journal";

  const [kind, setKind] = useState<Kind>(initialKind);
  const [voucherDate, setVoucherDate] = useState(() => todayISO());
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");
  const nextKey = useRef(3);
  const [lines, setLines] = useState<Line[]>([blank(1), blank(2)]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () => setLines((ls) => (ls.length >= MAX_LINES ? ls : [...ls, blank(nextKey.current++)]));
  const removeLine = (key: number) => setLines((ls) => (ls.length <= 2 ? ls : ls.filter((l) => l.key !== key)));

  function changeKind(k: Kind) {
    if (k === kind) return;
    setKind(k);
    // A contra may only use cash / bank ledgers, so earlier picks are cleared rather than silently kept.
    setLines((ls) => ls.map((l) => ({ ...l, ledger: null })));
    router.replace(`/app/accounting/vouchers/new?type=${k}`, { scroll: false });
  }

  // ---- exact totals (BigInt paise; never floats)
  const debitTotal = useMemo(() => sumPaise(lines.map((l) => l.debit)), [lines]);
  const creditTotal = useMemo(() => sumPaise(lines.map((l) => l.credit)), [lines]);
  const diff = debitTotal - creditTotal;
  const balanced = diff === 0n && debitTotal > 0n;

  const lineOk = (l: Line) => !!l.ledger && (amt(l.debit) > 0n) !== (amt(l.credit) > 0n);
  const allLinesOk = lines.length >= 2 && lines.every(lineOk);
  const dateOk = isISODate(voucherDate);
  const canPost = writable && !busy && dateOk && allLinesOk && balanced;

  const reasons: string[] = [];
  if (!dateOk) reasons.push("Enter the voucher date.");
  if (!allLinesOk) reasons.push("Every line needs a ledger and either a debit or a credit amount (not both).");
  if (diff !== 0n) reasons.push(`Debit and credit must be equal: ${diff > 0n ? "debit" : "credit"} is higher by ${fmtMoney(fromPaise(diff < 0n ? -diff : diff))}.`);
  else if (debitTotal === 0n) reasons.push("Enter an amount.");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canPost) return;
    setBusy(true);
    setErrors({});
    setGeneral(null);
    try {
      const v = await post<VoucherDetail>("/app/vouchers/journal", {
        type: kind,
        voucher_date: voucherDate,
        narration: narration.trim() || null,
        reference: reference.trim() || null,
        lines: lines.map((l) => ({ ledger_id: l.ledger!.id, debit: fromPaise(amt(l.debit)), credit: fromPaise(amt(l.credit)) })),
      });
      void refreshAfterPosting();
      toast.success(`${kind === "contra" ? "Contra" : "Journal"} voucher ${v.number} was posted.`);
      router.push(`/app/accounting/vouchers/${v.id}`);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) {
        setErrors(err.fields);
        const known = new Set(["lines", "voucher_date", "narration", "reference", "type"]);
        const rest = Object.entries(err.fields).filter(([k]) => !known.has(k) && !/^lines\.\d+\./.test(k)).map(([, m]) => m);
        setGeneral(rest.length ? rest.join(" ") : null);
      } else {
        setGeneral(friendlyError(err).message);
      }
      setBusy(false);
    }
  }

  const lineError = (i: number) => Object.entries(errors).filter(([k]) => k.startsWith(`lines.${i}.`)).map(([, m]) => m).join(" ") || undefined;
  const pickerHint = kind === "contra" ? "Cash and bank accounts only" : undefined;

  return (
    <>
      <PageHeader
        title={kind === "contra" ? "New contra voucher" : "New journal voucher"}
        description={kind === "contra"
          ? "Move money between your cash and bank accounts. Total debit must equal total credit."
          : "Record an adjustment or any entry that is not an invoice, bill, receipt, payment or expense. Total debit must equal total credit."}
        actions={<ButtonLink href="/app/accounting/vouchers" variant="secondary">Back to Day Book</ButtonLink>}
      />
      <ReadOnlyNotice />

      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        {general && <Alert tone="danger" title="The voucher could not be posted">{general}</Alert>}

        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <RadioGroup<Kind> name="voucher-kind" label="Voucher type" value={kind} onChange={changeKind} className="sm:col-span-2"
              options={[{ value: "journal", label: "Journal", hint: "Any ledgers" }, { value: "contra", label: "Contra", hint: "Cash and bank only" }]} />
            <Input label="Voucher date" type="date" required value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} error={errors.voucher_date} />
            <Input label="Reference" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} error={errors.reference}
              hint="Optional: cheque, slip or document number" />
            <Textarea label="Narration" className="sm:col-span-2" rows={2} maxLength={500} value={narration} onChange={(e) => setNarration(e.target.value)}
              error={errors.narration} hint="Optional: what this entry is for" />
          </div>
        </Card>

        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-ink">Entries</h2>
            <span className="text-xs text-muted">{lines.length} lines · at least 2 · enter either a debit or a credit on each line</span>
          </div>

          {/* column headings (wide screens); on narrow screens every field shows its own label */}
          <div className="mb-1 hidden grid-cols-[minmax(0,1fr)_9rem_9rem_2.25rem] gap-3 px-1 text-xs font-semibold uppercase tracking-wide text-muted lg:grid" aria-hidden>
            <span>Ledger</span><span className="text-right">Debit</span><span className="text-right">Credit</span><span />
          </div>

          <ol className="space-y-3 lg:space-y-2">
            {lines.map((l, i) => {
              const n = i + 1;
              const err = lineError(i);
              return (
                <li key={l.key} className={clsx("rounded-md border border-line-soft p-3 lg:border-0 lg:p-0", "lg:[&_label]:mb-0")}>
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_9rem_9rem_2.25rem] lg:items-start">
                    <LedgerPicker
                      label={<span className="lg:sr-only">Ledger<span className="sr-only"> for line {n}</span></span>}
                      value={l.ledger} onChange={(v) => setLine(l.key, { ledger: v })} cashBank={kind === "contra"} includeParties={kind === "journal"}
                      placeholder={kind === "contra" ? "Search cash or bank account…" : "Search ledger…"} />
                    <MoneyInput label={<span className="lg:sr-only">Debit<span className="sr-only"> for line {n}</span></span>} value={l.debit}
                      onChange={(v) => setLine(l.key, { debit: v, credit: amt(v) > 0n ? "" : l.credit })} className="[&_input]:text-right" />
                    <MoneyInput label={<span className="lg:sr-only">Credit<span className="sr-only"> for line {n}</span></span>} value={l.credit}
                      onChange={(v) => setLine(l.key, { credit: v, debit: amt(v) > 0n ? "" : l.debit })} className="[&_input]:text-right" />
                    <Button variant="ghost" size="md" className="justify-self-end px-2 text-muted hover:text-danger-700 lg:justify-self-auto" aria-label={`Remove line ${n}`}
                      disabled={lines.length <= 2} onClick={() => removeLine(l.key)}>
                      <Trash2 size={16} aria-hidden /><span className="lg:hidden">Remove line</span>
                    </Button>
                  </div>
                  {err && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{err}</p>}
                </li>
              );
            })}
          </ol>
          {pickerHint && <p className="mt-2 text-xs text-muted">{pickerHint}.</p>}

          <div className="mt-3">
            <Button variant="secondary" size="sm" icon={<Plus size={14} aria-hidden />} onClick={addLine} disabled={lines.length >= MAX_LINES}>Add line</Button>
          </div>

          {errors.lines && <p role="alert" className="mt-3 text-sm font-medium text-danger-600">{errors.lines}</p>}

          <dl className="mt-5 grid gap-3 rounded-md bg-canvas px-4 py-3 text-sm sm:grid-cols-3" aria-label="Totals">
            <div><dt className="text-xs font-medium uppercase tracking-wide text-muted">Total debit</dt><dd className="num mt-0.5 text-base font-semibold">{fmtMoney(fromPaise(debitTotal))}</dd></div>
            <div><dt className="text-xs font-medium uppercase tracking-wide text-muted">Total credit</dt><dd className="num mt-0.5 text-base font-semibold">{fmtMoney(fromPaise(creditTotal))}</dd></div>
            <div aria-live="polite">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Difference</dt>
              <dd className={clsx("num mt-0.5 text-base font-semibold", diff === 0n ? (debitTotal > 0n ? "text-brand-700" : "text-ink") : "text-danger-700")}>
                {diff === 0n ? (debitTotal > 0n ? "Balanced" : fmtMoney("0.00")) : `${fmtMoney(fromPaise(diff < 0n ? -diff : diff))} ${diff > 0n ? "more debit" : "more credit"}`}
              </dd>
            </div>
          </dl>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-xs text-muted" id="post-hint">
            {canPost ? "Posting is final: an entry can later be cancelled, which adds a reversing entry, but it is never edited or deleted." : reasons[0]}
          </p>
          <div className="flex items-center gap-2">
            <ButtonLink href="/app/accounting/vouchers" variant="secondary">Cancel</ButtonLink>
            <Button type="submit" loading={busy} disabled={!canPost} aria-describedby="post-hint">Post voucher</Button>
          </div>
        </div>
        {!writable && <p className="text-xs text-muted">Posting is turned off while your subscription is read-only.</p>}
      </form>
    </>
  );
}

export function JournalForm() {
  return <RequirePermission permission="voucher:create" what="creating vouchers"><Inner /></RequirePermission>;
}

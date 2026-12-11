"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Card, PageHeader } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { friendlyError } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { ApiError, post } from "@/lib/api";
import { fromPaise, tryPaise } from "@/lib/books/decimal";
import type { Ledger, VoucherDetail } from "@/lib/books/types";
import { LedgerPicker, MoneyInput, todayISO } from "@/components/books/shared";
import { isISODate } from "@/components/books/reports/format";
import { refreshAfterPosting } from "./voucher-meta";

const FIELDS = ["voucher_date", "expense_ledger_id", "paid_from_ledger_id", "amount", "narration", "reference"];

function Inner() {
  const { writable } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const [voucherDate, setVoucherDate] = useState(() => todayISO());
  const [expense, setExpense] = useState<Ledger | null>(null);
  const [paidFrom, setPaidFrom] = useState<Ledger | null>(null);
  const [amount, setAmount] = useState("");
  const [narration, setNarration] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  const paise = tryPaise(amount) ?? 0n;
  const ready = writable && !busy && isISODate(voucherDate) && !!expense && !!paidFrom && paise > 0n;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || !expense || !paidFrom) return;
    setBusy(true);
    setErrors({});
    setGeneral(null);
    try {
      const v = await post<VoucherDetail>("/app/vouchers/expense", {
        voucher_date: voucherDate,
        expense_ledger_id: expense.id,
        paid_from_ledger_id: paidFrom.id,
        amount: fromPaise(paise),
        narration: narration.trim() || null,
        reference: reference.trim() || null,
      });
      void refreshAfterPosting();
      toast.success(`Expense ${v.number} was recorded.`);
      router.push(`/app/accounting/vouchers/${v.id}`);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length > 0) {
        setErrors(err.fields);
        const rest = Object.entries(err.fields).filter(([k]) => !FIELDS.includes(k)).map(([, m]) => m);
        setGeneral(rest.length ? rest.join(" ") : null);
      } else {
        setGeneral(friendlyError(err).message);
      }
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Record expense"
        description="Record money spent from cash or a bank account on a business expense."
        actions={<ButtonLink href="/app/accounting/expenses" variant="secondary">Back to expenses</ButtonLink>}
      />
      <ReadOnlyNotice />

      <form onSubmit={(e) => void submit(e)} noValidate className="max-w-3xl space-y-5">
        <Alert tone="info">Records the expense only. To claim GST input credit on a purchase, record it as a Purchase Bill.</Alert>
        {general && <Alert tone="danger" title="The expense could not be recorded">{general}</Alert>}

        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Date" type="date" required value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} error={errors.voucher_date} />
            <MoneyInput label="Amount (₹)" required value={amount} onChange={setAmount} error={errors.amount} hint="Rupees and paise, e.g. 1250.50" />
            <LedgerPicker label="Expense account" required nature="expense" value={expense} onChange={setExpense} error={errors.expense_ledger_id}
              placeholder="Search expense accounts…" />
            <LedgerPicker label="Paid from" required cashBank value={paidFrom} onChange={setPaidFrom} error={errors.paid_from_ledger_id}
              placeholder="Search cash or bank account…" />
            <Input label="Reference" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} error={errors.reference}
              hint="Optional: receipt or voucher number" />
            <Textarea label="Narration" rows={2} maxLength={500} value={narration} onChange={(e) => setNarration(e.target.value)} error={errors.narration}
              hint="Optional: what it was for" />
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <ButtonLink href="/app/accounting/expenses" variant="secondary">Cancel</ButtonLink>
          <Button type="submit" loading={busy} disabled={!ready}>Record expense</Button>
        </div>
        {!writable && <p className="text-right text-xs text-muted">Recording is turned off while your subscription is read-only.</p>}
      </form>
    </>
  );
}

export function ExpenseForm() {
  return <RequirePermission permission="expense:create" what="recording expenses"><Inner /></RequirePermission>;
}

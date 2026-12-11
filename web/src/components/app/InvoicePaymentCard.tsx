"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Card, CardHeader } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, put, useApi } from "@/lib/api";
import type { InvoicePaymentSettings, Ledger } from "@/lib/books/types";
import { friendlyError } from "./errors";
import { useWorkspace } from "./workspace";

/** Settings → Business profile: which bank account and UPI ID print under "How to pay" on every sales invoice (with a UPI QR). */
export function InvoicePaymentCard() {
  const toast = useToast();
  const { can, canEdit } = useWorkspace();
  const editable = canEdit("company:edit");
  const settings = useApi<InvoicePaymentSettings>("/app/invoice-payment-settings");
  const banks = useApi<{ items: Ledger[] }>(can("ledger:view") ? "/app/ledgers" : null, { params: { cash_bank: true, active: true, limit: 200 } });
  const [bank, setBank] = useState("");
  const [upi, setUpi] = useState("");
  const [show, setShow] = useState(true);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settings.data) { setBank(settings.data.bank_ledger_id ?? ""); setUpi(settings.data.upi_id ?? ""); setShow(settings.data.show_on_invoice); }
  }, [settings.data]);

  const accounts = (banks.data?.items ?? []).filter((l) => l.bank_details?.account_number);
  const dirty = settings.data && (bank !== (settings.data.bank_ledger_id ?? "") || upi.trim() !== (settings.data.upi_id ?? "") || show !== settings.data.show_on_invoice);

  async function save() {
    setBusy(true); setFields({}); setError(null);
    try {
      const saved = await put<InvoicePaymentSettings>("/app/invoice-payment-settings", { bank_ledger_id: bank || null, upi_id: upi.trim() || null, show_on_invoice: show });
      void settings.mutate(saved, { revalidate: false });
      toast.success("Payment details saved. They now print on your sales invoices.");
    } catch (e) {
      if (e instanceof ApiError && e.fields && Object.keys(e.fields).length) setFields(e.fields);
      else setError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader title="Payment details on invoices"
        description="Printed under “How to pay” on every sales invoice and its PDF, with a UPI QR code for the balance due. Payments received against an invoice show on it as well." />
      {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
      <fieldset disabled={!editable || busy} className="grid gap-4 sm:grid-cols-2">
        <Select label="Bank account" value={bank} error={fields.bank_ledger_id} onChange={(e) => setBank(e.target.value)}
          hint={accounts.length ? "Account name, number, IFSC and bank as saved on the ledger." : <>No bank ledger with an account number yet. <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline-offset-2 hover:underline">Add one under Ledgers</Link>.</>}>
          <option value="">Don&apos;t print bank details</option>
          {accounts.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.bank_details.bank_name ?? "Bank"} ••{l.bank_details.account_number!.slice(-4)}</option>)}
        </Select>
        <Input label="UPI ID" value={upi} placeholder="yourname@okhdfc" autoComplete="off" error={fields.upi_id} onChange={(e) => setUpi(e.target.value)}
          hint="Optional. Customers scan the QR on the invoice to pay this ID the amount due." />
        <Checkbox className="sm:col-span-2" label="Show payment details on sales invoices" checked={show} onChange={(e) => setShow(e.target.checked)} />
      </fieldset>
      {editable && (
        <div className="mt-4 flex justify-end">
          <Button loading={busy} disabled={!dirty} onClick={() => void save()}>Save payment details</Button>
        </div>
      )}
    </Card>
  );
}

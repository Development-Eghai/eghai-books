"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Modal, PageSpinner } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select, Checkbox } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, put, useApi } from "@/lib/api";
import type { AccountGroup, Ledger } from "@/lib/books/types";
import { ErrorState, friendlyError } from "@/components/app/errors";
import { invalidate } from "@/components/app/workspace";
import { MoneyInput } from "@/components/books/shared";
import { amountError, amountOrNull, isZeroAmount, orNull } from "./amount";

export const PARTY_GROUPS = ["Sundry Debtors", "Sundry Creditors"];
const BALANCE_SHEET_NATURES = new Set(["asset", "liability", "equity"]);
export const NATURE_ORDER: AccountGroup["nature"][] = ["asset", "liability", "equity", "income", "expense"];
export const NATURE_LABEL: Record<AccountGroup["nature"], string> = {
  asset: "Assets", liability: "Liabilities", equity: "Capital and reserves", income: "Income", expense: "Expenses",
};
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export interface LedgerFormTarget {
  /** Present when editing. */
  ledger?: Ledger;
  /** When creating: pre-select this account group by name (e.g. "Bank Accounts"). */
  presetGroupName?: string;
}

/** Mount this only while the dialog is wanted: its state starts fresh every time it opens. */
export function LedgerFormModal({ target, onClose, onSaved }: { target: LedgerFormTarget; onClose: () => void; onSaved: () => void }) {
  const ledger = target.ledger;
  const editing = !!ledger;
  const locked = !!ledger?.is_system; // standard ledgers: the books rely on them, so group and status are fixed
  const toast = useToast();
  const groupsRes = useApi<{ items: AccountGroup[] }>("/app/account-groups");
  const groups = groupsRes.data?.items;

  const [name, setName] = useState(ledger?.name ?? "");
  const [groupId, setGroupId] = useState<string | null>(ledger?.group.id ?? null);
  const [opening, setOpening] = useState(ledger && !isZeroAmount(ledger.opening_balance) ? ledger.opening_balance : "");
  const [side, setSide] = useState<"Dr" | "Cr" | null>(ledger?.opening_dr_cr ?? null);
  const [bankName, setBankName] = useState(ledger?.bank_details.bank_name ?? "");
  const [accountNumber, setAccountNumber] = useState(ledger?.bank_details.account_number ?? "");
  const [ifsc, setIfsc] = useState(ledger?.bank_details.ifsc ?? "");
  const [branch, setBranch] = useState(ledger?.bank_details.branch ?? "");
  const [active, setActive] = useState(ledger?.is_active ?? true);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  const byId = new Map((groups ?? []).map((g) => [g.id, g]));
  const presetId = !editing && target.presetGroupName ? groups?.find((g) => g.name === target.presetGroupName)?.id : undefined;
  const effectiveGroupId = groupId ?? presetId ?? "";
  const group = byId.get(effectiveGroupId);
  const opensBalance = !!group && BALANCE_SHEET_NATURES.has(group.nature);
  const effSide: "Dr" | "Cr" = side ?? (group?.nature === "liability" || group?.nature === "equity" ? "Cr" : "Dr");
  const isBank = group?.name === "Bank Accounts";
  const willClearOpening = editing && !!group && !opensBalance && !!ledger && !isZeroAmount(ledger.opening_balance);

  /** "Current Assets › Bank Accounts" */
  const pathLabel = (g: AccountGroup): string => {
    const parts = [g.name];
    let cur = g;
    for (let i = 0; i < 6 && cur.parent_id; i++) {
      const parent = byId.get(cur.parent_id);
      if (!parent) break;
      parts.unshift(parent.name);
      cur = parent;
    }
    return parts.join(" › ");
  };
  const options = (groups ?? []).filter((g) => !PARTY_GROUPS.includes(g.name));

  function validate(): Record<string, string> {
    const f: Record<string, string> = {};
    if (name.trim().length < 2) f.name = "Enter the ledger name (at least 2 characters).";
    else if (name.trim().length > 200) f.name = "Use at most 200 characters.";
    if (!effectiveGroupId) f.group_id = "Choose an account group.";
    if (opensBalance) {
      const m = amountError(opening, { decimals: 2, maxInt: 13 });
      if (m) f.opening_balance = m;
    }
    if (isBank) {
      if (bankName.trim().length > 120) f.bank_name = "Use at most 120 characters.";
      if (accountNumber.trim().length > 34) f.account_number = "Use at most 34 characters.";
      if (branch.trim().length > 120) f.branch = "Use at most 120 characters.";
      const code = ifsc.trim().toUpperCase();
      if (code && !IFSC_RE.test(code)) f.ifsc = "An IFSC code has 4 letters, a zero, then 6 letters or digits, like HDFC0001234.";
    }
    return f;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local = validate();
    setFields(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    const body = {
      name: name.trim(),
      group_id: effectiveGroupId,
      opening_balance: opensBalance ? (amountOrNull(opening) ?? "0") : "0",
      opening_dr_cr: effSide,
      bank_name: isBank ? orNull(bankName) : null,
      account_number: isBank ? orNull(accountNumber) : null,
      ifsc: isBank ? orNull(ifsc.toUpperCase()) : null,
      branch: isBank ? orNull(branch) : null,
      is_active: locked ? true : active,
    };
    setBusy(true);
    try {
      if (editing && ledger) await put<Ledger>(`/app/ledgers/${ledger.id}`, body);
      else await post<Ledger>("/app/ledgers", body);
      void invalidate("/app/ledgers", "/app/reports", "/app/dashboard");
      toast.success(editing ? "Ledger saved." : isBank ? "Bank account added." : "Ledger added.");
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        const mapped: Record<string, string> = {};
        const other: string[] = [];
        for (const [k, v] of Object.entries(e.fields)) {
          if (["name", "group_id", "opening_balance", "bank_name", "account_number", "ifsc", "branch"].includes(k)) mapped[k] = v;
          else other.push(v);
        }
        setFields(mapped);
        setGeneral(other.length ? other.join(" ") : "Please correct the highlighted fields.");
      } else {
        setGeneral(friendlyError(e).message);
      }
    } finally {
      setBusy(false);
    }
  }

  const title = editing ? "Edit ledger" : isBank ? "Add bank account" : "New ledger";
  return (
    <Modal
      open onClose={onClose} size="lg" title={title}
      description={editing ? undefined : "Ledgers hold the running balance of one account, such as a bank account, a loan or an expense head."}
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="ledger-form" loading={busy} disabled={!groups}>{editing ? "Save changes" : isBank ? "Add bank account" : "Add ledger"}</Button></>}
    >
      {groupsRes.error ? (
        <ErrorState error={groupsRes.error} onRetry={() => void groupsRes.mutate()} title="We couldn't load the account groups" />
      ) : !groups ? (
        <PageSpinner label="Loading account groups…" />
      ) : (
        <form id="ledger-form" onSubmit={submit} noValidate className="space-y-4">
          {general && <Alert tone="danger">{general}</Alert>}
          {locked && (
            <Alert tone="info">This is a standard ledger that eGhai Books relies on. You can rename it and set its opening balance, but its group can&apos;t change and it can&apos;t be deactivated.</Alert>
          )}

          <Input label="Ledger name" required autoComplete="off" value={name} error={fields.name} onChange={(e) => setName(e.target.value)}
            placeholder={isBank ? "e.g. HDFC Bank Current Account" : undefined} hint="Must be unique among your ledgers." />

          <Select label="Account group" required value={effectiveGroupId} error={fields.group_id} disabled={locked}
            hint={locked ? "Standard ledgers stay in their group."
              : <>Customers and suppliers are added from their own pages (<Link href="/app/customers" className="underline">Customers</Link>, <Link href="/app/suppliers" className="underline">Suppliers</Link>), so those groups are not listed.</>}
            onChange={(e) => { setGroupId(e.target.value); if (!editing) setSide(null); }}>
            <option value="" disabled>Choose a group…</option>
            {NATURE_ORDER.map((n) => {
              const list = options.filter((g) => g.nature === n).sort((a, b) => pathLabel(a).localeCompare(pathLabel(b)));
              return list.length ? (
                <optgroup key={n} label={NATURE_LABEL[n]}>
                  {list.map((g) => <option key={g.id} value={g.id}>{pathLabel(g)}</option>)}
                </optgroup>
              ) : null;
            })}
            {locked && group && !options.some((g) => g.id === group.id) && <option value={group.id}>{pathLabel(group)}</option>}
          </Select>

          {isBank && (
            <fieldset className="space-y-4 rounded-md border border-line-soft p-4">
              <legend className="px-1 text-sm font-medium text-ink">Bank details</legend>
              <p className="text-xs text-muted">Saved for your reference. eGhai Books does not connect to your bank.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Bank name" autoComplete="off" value={bankName} error={fields.bank_name} onChange={(e) => setBankName(e.target.value)} />
                <Input label="Branch" autoComplete="off" value={branch} error={fields.branch} onChange={(e) => setBranch(e.target.value)} />
                <Input label="Account number" inputMode="numeric" autoComplete="off" spellCheck={false} value={accountNumber} error={fields.account_number}
                  className="[&_input]:font-mono" onChange={(e) => setAccountNumber(e.target.value)} />
                <Input label="IFSC code" autoComplete="off" spellCheck={false} maxLength={11} value={ifsc} error={fields.ifsc} placeholder="e.g. HDFC0001234"
                  className="[&_input]:font-mono [&_input]:uppercase" onChange={(e) => setIfsc(e.target.value)} />
              </div>
            </fieldset>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <MoneyInput label="Opening balance (₹)" value={opensBalance ? opening : ""} onChange={setOpening} error={fields.opening_balance}
              disabled={!opensBalance}
              hint={!group ? "Choose a group first."
                : opensBalance ? "What this account held when you started using eGhai Books. Leave blank if it was empty."
                : "Income and expense accounts start the year at zero, so there is no opening balance."} />
            <Select label="Balance side" value={effSide} disabled={!opensBalance} onChange={(e) => setSide(e.target.value as "Dr" | "Cr")}
              hint="Dr = a debit balance (money or value you hold). Cr = a credit balance (something you owe).">
              <option value="Dr">Dr (debit)</option>
              <option value="Cr">Cr (credit)</option>
            </Select>
          </div>
          {willClearOpening && <Alert tone="warning">This group can&apos;t have an opening balance, so the existing one ({ledger?.opening_balance} {ledger?.opening_dr_cr}) will be cleared when you save.</Alert>}

          {editing && !locked && (
            <Checkbox label="Active" hint="Inactive ledgers are hidden when you pick an account on new entries. Their history stays." checked={active} onChange={(e) => setActive(e.target.checked)} />
          )}
        </form>
      )}
    </Modal>
  );
}

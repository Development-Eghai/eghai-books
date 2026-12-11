"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookOpen, Landmark, Plus, SearchX } from "lucide-react";
import { Alert, Badge, Card, EmptyState, PageHeader, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { useApi } from "@/lib/api";
import type { AccountGroup, Ledger, Page } from "@/lib/books/types";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { DrCrText } from "@/components/books/shared";
import { LedgerFormModal, NATURE_LABEL, NATURE_ORDER, type LedgerFormTarget } from "./LedgerFormModal";
import { ListSkeleton, PartyLedgerLink } from "./parts";

export function LedgerList() {
  return (
    <RequirePermission permission="ledger:view" what="ledgers">
      <Inner />
    </RequirePermission>
  );
}

interface Section { id: string; name: string; nature: AccountGroup["nature"]; ledgers: Ledger[] }

function groupLedgers(items: Ledger[]): Section[] {
  const map = new Map<string, Section>();
  for (const l of items) {
    let s = map.get(l.group.id);
    if (!s) { s = { id: l.group.id, name: l.group.name, nature: l.group.nature, ledgers: [] }; map.set(l.group.id, s); }
    s.ledgers.push(l);
  }
  return [...map.values()].sort((a, b) => NATURE_ORDER.indexOf(a.nature) - NATURE_ORDER.indexOf(b.nature) || a.name.localeCompare(b.name));
}

function Inner() {
  const { can, canEdit } = useWorkspace();
  const mayCreate = can("ledger:create");
  const canAdd = canEdit("ledger:create");
  const canChange = canEdit("ledger:edit");
  const canStatement = can("report_financial:view");

  const [text, setText] = useState("");
  const q = useDebounced(text, 300).trim();
  const [nature, setNature] = useState<"" | AccountGroup["nature"]>("");
  const [editor, setEditor] = useState<LedgerFormTarget | null>(null);

  const { data, error, isValidating, mutate } = useApi<Page<Ledger>>("/app/ledgers", {
    params: { q: q || undefined, nature: nature || undefined, limit: 500 },
    swr: { keepPreviousData: true },
  });
  const sections = useMemo(() => groupLedgers(data?.items ?? []), [data]);

  const newButton = mayCreate ? (
    <Button icon={<Plus size={16} aria-hidden />} disabled={!canAdd} title={canAdd ? undefined : "Your subscription is read-only, so new records can't be added."} onClick={() => setEditor({})}>New ledger</Button>
  ) : null;

  return (
    <>
      <PageHeader
        title="Ledgers"
        description="Every account in your books, grouped by account group, with its current balance. Open a ledger to see its statement."
        actions={newButton}
      />
      <ReadOnlyNotice />

      <Card className="mb-4 !p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Landmark size={20} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-ink">How do I add my bank account?</p>
              <p className="mt-0.5 max-w-2xl text-sm text-muted">
                A bank account is a ledger under the &quot;Bank Accounts&quot; group. Once it is added you can choose it when you record receipts, payments and expenses.
                {!mayCreate && " Your role can't add ledgers, so ask the business owner or an administrator."}
              </p>
            </div>
          </div>
          {mayCreate && <Button variant="secondary" icon={<Landmark size={16} aria-hidden />} disabled={!canAdd} onClick={() => setEditor({ presetGroupName: "Bank Accounts" })}>Add bank account</Button>}
        </div>
      </Card>
      <p className="mb-4 text-sm text-muted">
        Customers and suppliers have their own ledgers, created automatically when you add them from <Link href="/app/customers" className="font-medium text-brand-700 hover:underline">Customers</Link> or{" "}
        <Link href="/app/suppliers" className="font-medium text-brand-700 hover:underline">Suppliers</Link>.
      </p>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input type="search" aria-label="Search ledgers" placeholder="Search ledgers by name" value={text} autoComplete="off" className="w-full sm:w-80" onChange={(e) => setText(e.target.value)} />
        <Select aria-label="Account type" value={nature} className="w-full sm:w-56" onChange={(e) => setNature(e.target.value as typeof nature)}>
          <option value="">All account types</option>
          {NATURE_ORDER.map((n) => <option key={n} value={n}>{NATURE_LABEL[n]}</option>)}
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your ledgers" />
      ) : !data ? (
        <ListSkeleton />
      ) : data.items.length === 0 ? (
        q || nature ? (
          <EmptyState
            icon={<SearchX size={28} aria-hidden />} title="No ledgers match"
            description="Try a different name, or show all account types."
            action={<Button variant="secondary" onClick={() => { setText(""); setNature(""); }}>Clear filters</Button>}
          />
        ) : (
          <EmptyState icon={<BookOpen size={28} aria-hidden />} title="No ledgers yet" description="The standard ledgers are created with your business. If you see this, please contact support."
            action={mayCreate && canAdd ? <Button icon={<Plus size={16} aria-hidden />} onClick={() => setEditor({})}>New ledger</Button> : undefined} />
        )
      ) : (
        <div className={isValidating ? "space-y-6 opacity-70 transition-opacity" : "space-y-6"} aria-busy={isValidating}>
          {data.total > data.items.length && (
            <Alert tone="warning">Showing the first {data.items.length} of {data.total} ledgers. Use the search box to find the others.</Alert>
          )}
          {sections.map((s) => (
            <section key={s.id} aria-labelledby={`grp-${s.id}`}>
              <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id={`grp-${s.id}`} className="text-base font-semibold text-ink">{s.name}</h2>
                <span className="text-xs text-muted">{NATURE_LABEL[s.nature]} · {s.ledgers.length} {s.ledgers.length === 1 ? "ledger" : "ledgers"}</span>
              </div>
              <TableWrap>
                <Table>
                  <thead><tr><Th>Ledger</Th><Th align="right">Balance</Th><Th align="right"><span className="sr-only">Actions</span></Th></tr></thead>
                  <tbody>
                    {s.ledgers.map((l) => {
                      const party = l.is_party_ledger;
                      const acct = l.bank_details.account_number;
                      const bankLine = [l.bank_details.bank_name, acct ? `A/c ending ${acct.slice(-4)}` : null, l.bank_details.ifsc].filter(Boolean).join(" · ");
                      return (
                        <tr key={l.id} className={l.is_active ? undefined : "bg-canvas/50 text-muted"}>
                          <Td>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {canStatement
                                ? <Link href={`/app/accounting/ledgers/${l.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">{l.name}</Link>
                                : <span className="font-medium">{l.name}</span>}
                              {l.is_system && <Badge>Standard</Badge>}
                              {party && <Badge tone="info">{l.group.name === "Sundry Creditors" ? "Supplier" : "Customer"}</Badge>}
                              {!l.is_active && <Badge tone="warning">Inactive</Badge>}
                            </div>
                            {bankLine && <span className="block text-xs text-muted">{bankLine}</span>}
                          </Td>
                          <Td align="right"><DrCrText value={l.balance} /></Td>
                          <Td align="right" className="whitespace-nowrap">
                            {party
                              ? <PartyLedgerLink ledger={l} can={can} />
                              : canChange && <Button size="sm" variant="ghost" aria-label={`Edit ${l.name}`} onClick={() => setEditor({ ledger: l })}>Edit</Button>}
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableWrap>
            </section>
          ))}
          <p className="text-xs text-muted">Dr = debit balance, Cr = credit balance. Balances include every posted entry.</p>
        </div>
      )}

      {editor && <LedgerFormModal target={editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void mutate(); }} />}
    </>
  );
}

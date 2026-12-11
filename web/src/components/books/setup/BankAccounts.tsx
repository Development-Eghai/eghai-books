"use client";

import Link from "next/link";
import { Landmark } from "lucide-react";
import { Alert, Badge, EmptyState, PageHeader, Skeleton, Table, TableWrap, Td, Th } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { date, number } from "@/lib/format";
import { ErrorState } from "@/components/app/errors";
import { RequirePermission } from "@/components/app/helpers";
import { DrCrText } from "@/components/books/shared";
import { maskAccount } from "./common";
import type { BankAccountRow } from "./types";

/** `/app/accounting/banking`: the company's bank accounts, each opening its reconciliation checklist. */
export function BankAccountsPage() {
  return (
    <RequirePermission permission="banking:view" what="banking">
      <Inner />
    </RequirePermission>
  );
}

function Inner() {
  const { data, error, isLoading, mutate } = useApi<{ items: BankAccountRow[] }>("/app/banking/accounts");

  return (
    <>
      <PageHeader
        title="Banking"
        description="Check your bank accounts against your bank statements. This is a manual checklist over your own entries: eGhai Books does not connect to your bank or import statements."
      />

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load your bank accounts" />
      ) : isLoading || !data ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading bank accounts">
          <Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" />
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<Landmark size={28} aria-hidden />}
          title="You have no bank account yet"
          description="Add one under Accounting > Ledgers (choose the Bank Accounts group). It will then appear here for reconciliation."
          action={<ButtonLink href="/app/accounting/ledgers" variant="secondary">Go to Ledgers</ButtonLink>}
        />
      ) : (
        <>
          <TableWrap>
            <Table>
              <thead>
                <tr>
                  <Th>Account</Th><Th>Bank details</Th><Th align="right">Book balance</Th>
                  <Th align="right">Uncleared entries</Th><Th>Last cleared</Th><Th align="right"><span className="sr-only">Actions</span></Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => {
                  const acct = maskAccount(a.bank_details.account_number);
                  const href = `/app/accounting/banking/${a.id}`;
                  return (
                    <tr key={a.id} className={a.is_active ? undefined : "bg-canvas/50 text-muted"}>
                      <Td>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={href} className="font-medium text-brand-700 underline-offset-2 hover:underline">{a.name}</Link>
                          {!a.is_active && <Badge tone="warning">Inactive</Badge>}
                        </div>
                      </Td>
                      <Td className="text-[13px]">
                        {a.bank_details.bank_name || acct || a.bank_details.ifsc ? (
                          <div className="space-y-0.5">
                            {a.bank_details.bank_name && <div>{a.bank_details.bank_name}</div>}
                            {acct && <div className="font-mono" aria-label={`Account number ending ${acct.last4}`}>{acct.text}</div>}
                            {a.bank_details.ifsc && <div className="font-mono text-muted">{a.bank_details.ifsc}</div>}
                          </div>
                        ) : <span className="text-muted">No bank details saved</span>}
                      </Td>
                      <Td align="right"><DrCrText value={a.book_balance} /></Td>
                      <Td align="right" num>
                        {a.uncleared_entries > 0
                          ? <span className="font-medium">{number(a.uncleared_entries)}</span>
                          : <span className="text-muted">None</span>}
                      </Td>
                      <Td className="whitespace-nowrap">{a.last_cleared_on ? date(a.last_cleared_on) : <span className="text-muted">Nothing cleared yet</span>}</Td>
                      <Td align="right" className="whitespace-nowrap">
                        <ButtonLink href={href} size="sm" variant="secondary">Reconcile<span className="sr-only"> {a.name}</span></ButtonLink>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
          <Alert tone="info" className="mt-4" title="How reconciliation works here">
            Open an account, enter the closing balance from your bank statement and tick the entries that appear on it. The opening balance of an account counts as already cleared.
            Need another account? Add it under{" "}
            <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Accounting &gt; Ledgers</Link> (choose the Bank Accounts group).
          </Alert>
        </>
      )}
    </>
  );
}

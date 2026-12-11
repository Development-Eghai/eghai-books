"use client";

import Link from "next/link";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Landmark } from "lucide-react";
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, Skeleton, Table, TableWrap, Td, Th, useDebounced } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { date, money, number, titleCase } from "@/lib/format";
import { fromPaise, sumPaise, tryPaise } from "@/lib/books/decimal";
import { ErrorState } from "@/components/app/errors";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { DrCrText, MoneyInput, todayISO } from "@/components/books/shared";
import { absAmount, drCrFromPaise, isCompleteAmount, isNegative, isZero, maskAccount, signedPaise, useReportAction } from "./common";
import { MAX_CLEAR_AT_ONCE, type ClearResult, type ReconcileRow, type ReconcileShow, type Reconciliation, type UnclearResult } from "./types";

const PAGE_SIZE = 50;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

const SHOW_OPTIONS: { value: ReconcileShow; label: string }[] = [
  { value: "uncleared", label: "Uncleared entries" },
  { value: "cleared", label: "Cleared entries" },
  { value: "all", label: "All entries" },
];

const DATE_INPUT =
  "w-[9.5rem] rounded-md border bg-white px-2 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas disabled:text-muted";

/** `/app/accounting/banking/[ledgerId]` */
export function BankReconcilePage({ ledgerId }: { ledgerId: string }) {
  return (
    <RequirePermission permission="banking:view" what="banking">
      <Inner key={ledgerId} ledgerId={ledgerId} />
    </RequirePermission>
  );
}

/** "12." is still being typed; ".5" is a valid amount the server would not accept as written. */
function normalise(v: string): string {
  const s = v.trim();
  return s.startsWith(".") ? `0${s}` : s;
}

function Inner({ ledgerId }: { ledgerId: string }) {
  const { can, canEdit } = useWorkspace();
  const toast = useToast();
  const reportAction = useReportAction();
  const today = useMemo(() => todayISO(), []);

  const [asOf, setAsOf] = useState(today);
  const [show, setShow] = useState<ReconcileShow>("uncleared");
  const [stmt, setStmt] = useState("");
  const [overdrawn, setOverdrawn] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [dates, setDates] = useState<Record<number, string>>({});
  const [bulkDate, setBulkDate] = useState(today);
  const [busy, setBusy] = useState<"clear" | number | null>(null);

  const editable = canEdit("banking:edit");
  const mayEdit = can("banking:edit");

  // The statement balance is sent once it is a complete amount; "overdrawn" makes it negative (money owed to the bank).
  const stmtDebounced = useDebounced(stmt, 450);
  const stmtClean = normalise(stmtDebounced);
  const stmtParam = isCompleteAmount(stmtClean) ? (overdrawn && !isZero(stmtClean) ? `-${stmtClean}` : stmtClean) : undefined;

  const asOfOk = ISO_RE.test(asOf);
  const { data, error, isLoading, isValidating, mutate } = useApi<Reconciliation>(asOfOk ? "/app/banking/reconcile" : null, {
    params: { ledger_id: ledgerId, as_of: asOf, show, statement_balance: stmtParam },
    swr: { keepPreviousData: true },
  });

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pageUncleared = pageRows.filter((r) => !r.cleared_on);
  const selectedRows = useMemo(() => rows.filter((r) => !r.cleared_on && selected.has(r.line_id)), [rows, selected]);
  const pageSelectedCount = pageUncleared.filter((r) => selected.has(r.line_id)).length;

  const dateFor = (r: ReconcileRow) => dates[r.line_id] ?? today;
  const dateProblem = (d: string): string | null => (!ISO_RE.test(d) ? "Enter a date." : d > today ? "Can't be in the future." : null);
  const badDates = selectedRows.filter((r) => dateProblem(dateFor(r)) !== null);
  const tooMany = selectedRows.length > MAX_CLEAR_AT_ONCE;

  // What the figures would be once the ticked entries are saved as cleared (a preview; the server recomputes after saving).
  const preview = useMemo(() => {
    if (!data || selectedRows.length === 0) return null;
    const net = sumPaise(selectedRows.map((r) => r.debit)) - sumPaise(selectedRows.map((r) => r.credit));
    const diff = data.difference !== undefined ? tryPaise(data.difference) : null;
    return {
      deposits: fromPaise(sumPaise(selectedRows.map((r) => r.debit))),
      payments: fromPaise(sumPaise(selectedRows.map((r) => r.credit))),
      cleared: drCrFromPaise(signedPaise(data.cleared_balance) + net),
      difference: diff === null ? null : fromPaise(diff - net),
    };
  }, [data, selectedRows]);

  function toggle(id: number, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }

  function togglePage(on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of pageUncleared) { if (on) next.add(r.line_id); else next.delete(r.line_id); }
      return next;
    });
  }

  function applyBulkDate() {
    if (dateProblem(bulkDate)) return;
    setDates((prev) => {
      const next = { ...prev };
      for (const r of selectedRows) next[r.line_id] = bulkDate;
      return next;
    });
  }

  async function clearSelected() {
    if (busy !== null || selectedRows.length === 0 || badDates.length > 0 || tooMany) return;
    const count = selectedRows.length;
    setBusy("clear");
    try {
      const res = await post<ClearResult>("/app/banking/clear", {
        ledger_id: ledgerId,
        items: selectedRows.map((r) => ({ line_id: r.line_id, cleared_on: dateFor(r) })),
      });
      const n = res?.cleared ?? count;
      toast.success(`${number(n)} ${n === 1 ? "entry" : "entries"} marked as cleared.`);
      setSelected(new Set());
      setDates({});
      await Promise.all([mutate(), invalidate("/app/banking/accounts")]);
    } catch (e) {
      reportAction(e);
      void mutate(); // the list may be out of date (for example, an entry was cleared from another tab)
    } finally {
      setBusy(null);
    }
  }

  async function undo(r: ReconcileRow) {
    if (busy !== null) return;
    setBusy(r.line_id);
    try {
      const res = await post<UnclearResult>("/app/banking/unclear", { ledger_id: ledgerId, line_ids: [r.line_id] });
      toast.success(res && res.uncleared === 0 ? "That entry was already not cleared." : `Entry ${r.number} marked as not cleared.`);
      await Promise.all([mutate(), invalidate("/app/banking/accounts")]);
    } catch (e) {
      reportAction(e);
    } finally {
      setBusy(null);
    }
  }

  // ---------------------------------------------------------------------------------------------- header
  const details = data?.ledger.bank_details;
  const acct = maskAccount(details?.account_number);
  const detailLine = [details?.bank_name, acct ? `A/c ${acct.text}` : null, details?.ifsc].filter(Boolean).join(" · ");
  const header = (
    <>
      <Link href="/app/accounting/banking" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
        <ArrowLeft size={14} aria-hidden /> All bank accounts
      </Link>
      <PageHeader
        title={data ? data.ledger.name : "Bank reconciliation"}
        description={detailLine ? `${detailLine}. Tick the entries that appear on your bank statement.` : "Tick the entries that appear on your bank statement."}
      />
    </>
  );

  if (error && !data) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <>
        {header}
        {notFound ? (
          <EmptyState
            icon={<Landmark size={28} aria-hidden />} title="Bank account not found"
            description="This account doesn't exist, or it isn't in the Bank Accounts group."
            action={<Link href="/app/accounting/banking" className="text-sm font-medium text-brand-700 underline underline-offset-2">Back to your bank accounts</Link>}
          />
        ) : (
          <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load this reconciliation" />
        )}
      </>
    );
  }

  // The result of comparing the typed statement balance with the cleared balance (only when it matches what is typed now).
  const statementShown = data?.statement_balance !== undefined && stmtParam !== undefined && tryPaise(data.statement_balance) === tryPaise(stmtParam);
  const diff = statementShown ? data?.difference : undefined;
  const diffNeg = diff !== undefined && isNegative(diff);

  return (
    <>
      {header}
      <ReadOnlyNotice />

      {/* ---------------------------------------------------------------- controls */}
      <Card className="mb-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[12rem_1fr_14rem]">
          <Input
            type="date" label="As of" value={asOf} onChange={(e) => { setAsOf(e.target.value); setPage(1); }}
            hint={asOfOk ? "Entries dated up to this day." : "Enter a date to see the entries."} error={asOfOk ? undefined : "Enter a valid date."}
          />
          <div>
            <MoneyInput
              label="Closing balance as per your bank statement" value={stmt} onChange={setStmt}
              hint="Optional. Enter it to see whether the entries you have cleared explain it."
            />
            <Checkbox className="mt-2" label="The statement shows an overdrawn balance (money owed to the bank)" checked={overdrawn} onChange={(e) => setOverdrawn(e.target.checked)} />
          </div>
          <Select label="Show" value={show} onChange={(e) => { setShow(e.target.value as ReconcileShow); setPage(1); }}>
            {SHOW_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>
      </Card>

      {isLoading || !data ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading reconciliation">
          <Skeleton className="h-24" /><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" />
        </div>
      ) : (
        <div className={clsx("space-y-4", isValidating && "opacity-70 transition-opacity")} aria-busy={isValidating}>
          {error && <ErrorState error={error} onRetry={() => void mutate()} title="We couldn't refresh this reconciliation" />}

          <Summary data={data} />

          {/* -------------------------------------------------------------- statement check */}
          {stmtParam !== undefined && !statementShown && (
            <p className="text-sm text-muted" role="status">Checking the statement balance…</p>
          )}
          {statementShown && data.statement_balance !== undefined && diff !== undefined && (
            data.reconciled ? (
              <Alert
                tone="success"
                title={<span className="flex items-center gap-2 text-base"><CheckCircle2 size={18} aria-hidden className="shrink-0" /> Reconciled</span>}
              >
                Your cleared entries match the statement balance of {statementText(data.statement_balance)} (cleared balance <DrCrText value={data.cleared_balance} />).
              </Alert>
            ) : (
              <Alert
                tone="warning"
                title={<span className="flex items-center gap-2 text-base"><AlertTriangle size={18} aria-hidden className="shrink-0" /> Your cleared entries differ from the statement by {money(absAmount(diff))}</span>}
              >
                <p>
                  Statement balance {statementText(data.statement_balance)}, cleared balance in your books <DrCrText value={data.cleared_balance} />.{" "}
                  {diffNeg
                    ? "The statement shows less than your cleared entries. Check for a payment, charge or cheque on the statement that is missing from your books or not ticked yet, and for a deposit you ticked that is not on the statement."
                    : "The statement shows more than your cleared entries. Check for a deposit on the statement that is missing from your books or not ticked yet, and for a payment you ticked that has not left the bank."}
                </p>
                <p className="mt-1">Also check the &quot;As of&quot; date, and that the opening balance of this account matches the opening balance of your statement.</p>
              </Alert>
            )
          )}

          {data.truncated && (
            <Alert tone="warning" title="Only the first 1,000 entries are listed">
              They are shown oldest first. The figures above still include every entry up to the &quot;As of&quot; date. Narrow the list with the filter or the date, or mark these and save: the next entries will then appear.
            </Alert>
          )}
          {!mayEdit && <p className="text-sm text-muted">You can view this reconciliation, but your role can&apos;t mark entries as cleared.</p>}

          {/* -------------------------------------------------------------- entries */}
          {rows.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={28} aria-hidden />}
              title={show === "uncleared" ? "Nothing left to clear" : show === "cleared" ? "No cleared entries yet" : "No entries"}
              description={show === "uncleared"
                ? `Every entry dated up to ${date(data.as_of)} is marked as cleared.`
                : show === "cleared" ? "Entries you tick as cleared will be listed here." : `There are no entries in this account up to ${date(data.as_of)}.`}
            />
          ) : (
            <>
              <TableWrap>
                <Table>
                  <thead>
                    <tr>
                      {editable && (
                        <Th className="w-10 px-1!">
                          <SelectAllBox
                            label="Select all uncleared entries on this page" disabled={pageUncleared.length === 0}
                            checked={pageUncleared.length > 0 && pageSelectedCount === pageUncleared.length}
                            indeterminate={pageSelectedCount > 0 && pageSelectedCount < pageUncleared.length}
                            onChange={(on) => togglePage(on)}
                          />
                        </Th>
                      )}
                      <Th>Date</Th><Th>Voucher</Th><Th>Narration</Th><Th>Reference</Th>
                      <Th align="right">Deposit</Th><Th align="right">Payment</Th><Th>Cleared on</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r) => {
                      const cleared = r.cleared_on !== null;
                      const isSel = !cleared && selected.has(r.line_id);
                      const problem = isSel ? dateProblem(dateFor(r)) : null;
                      return (
                        <tr key={r.line_id} className={isSel ? "bg-brand-50" : undefined}>
                          {editable && (
                            <Td className="px-1!">
                              {cleared ? null : (
                                <label className="flex h-10 w-10 cursor-pointer items-center justify-center">
                                  <input
                                    type="checkbox" className="h-4 w-4 accent-brand-600" checked={isSel}
                                    aria-label={`Select entry ${r.number} dated ${date(r.date)}`}
                                    onChange={(e) => toggle(r.line_id, e.target.checked)}
                                  />
                                </label>
                              )}
                            </Td>
                          )}
                          <Td className="whitespace-nowrap">{date(r.date)}</Td>
                          <Td>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {can("voucher:view")
                                ? <Link href={`/app/accounting/vouchers/${r.voucher_id}`} className="whitespace-nowrap font-medium text-brand-700 underline-offset-2 hover:underline">{r.number}</Link>
                                : <span className="whitespace-nowrap font-medium">{r.number}</span>}
                              {r.voucher_status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
                              {r.is_reversal && <Badge tone="warning">Reversal</Badge>}
                            </div>
                            <span className="block text-xs text-muted">{titleCase(r.type)}</span>
                          </Td>
                          <Td className="max-w-[16rem] wrap-break-word text-[13px]">{r.narration || <span className="text-muted">—</span>}</Td>
                          <Td className="max-w-40 wrap-break-word font-mono text-[13px]">{r.reference || <span className="font-sans text-muted">—</span>}</Td>
                          <Td align="right" num>{isZero(r.debit) ? <span className="text-muted">—</span> : money(r.debit)}</Td>
                          <Td align="right" num>{isZero(r.credit) ? <span className="text-muted">—</span> : money(r.credit)}</Td>
                          <Td>
                            {cleared ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="whitespace-nowrap"><Badge tone="success">Cleared</Badge> <span className="num">{date(r.cleared_on)}</span></span>
                                {editable && (
                                  <Button size="sm" variant="ghost" loading={busy === r.line_id} disabled={busy !== null && busy !== r.line_id} onClick={() => void undo(r)}>
                                    Undo<span className="sr-only"> clearing of {r.number}</span>
                                  </Button>
                                )}
                              </div>
                            ) : editable ? (
                              <div>
                                <input
                                  type="date" max={today} value={dateFor(r)} disabled={!isSel}
                                  aria-label={`Cleared on date for ${r.number}`} aria-invalid={problem ? true : undefined}
                                  className={clsx(DATE_INPUT, "h-9", problem ? "border-danger-600" : "border-line")}
                                  onChange={(e) => setDates((prev) => ({ ...prev, [r.line_id]: e.target.value }))}
                                />
                                {problem && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{problem}</p>}
                              </div>
                            ) : <span className="text-muted">Not cleared</span>}
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableWrap>
              {rows.length > PAGE_SIZE && <Pagination page={safePage} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />}
            </>
          )}

          {data.notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
              {data.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
        </div>
      )}

      {/* ---------------------------------------------------------------- sticky action bar */}
      {editable && selectedRows.length > 0 && preview && (
        <div role="region" aria-label="Entries selected to mark as cleared"
          className="sticky bottom-3 z-20 mt-4 rounded-[var(--radius-card)] border border-brand-200 bg-white p-3 shadow-[var(--shadow-pop)] sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">{number(selectedRows.length)} {selectedRows.length === 1 ? "entry" : "entries"} selected</p>
              <p className="num text-ink-soft">Deposits {money(preview.deposits)} · Payments {money(preview.payments)}</p>
              <p className="num text-muted">
                Cleared balance would become <DrCrText value={preview.cleared} />
                {preview.difference !== null && statementShown && (
                  <> · difference from the statement would be {money(absAmount(preview.difference))}{isZero(preview.difference) ? " (reconciled)" : ""}</>
                )}
              </p>
              {tooMany && <p role="alert" className="mt-1 font-medium text-danger-700">Select at most {MAX_CLEAR_AT_ONCE} entries at a time, then save and select the rest.</p>}
              {!tooMany && badDates.length > 0 && <p role="alert" className="mt-1 font-medium text-danger-700">Fix the highlighted dates: a cleared date can&apos;t be empty or in the future.</p>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label htmlFor="bulk-cleared-on" className="mb-1 block text-xs text-muted">Cleared date for all selected</label>
                <div className="flex gap-2">
                  <input id="bulk-cleared-on" type="date" max={today} value={bulkDate} className={clsx(DATE_INPUT, "h-10 border-line")} onChange={(e) => setBulkDate(e.target.value)} />
                  <Button variant="secondary" disabled={dateProblem(bulkDate) !== null} onClick={applyBulkDate}>Apply</Button>
                </div>
              </div>
              <Button variant="secondary" onClick={() => setSelected(new Set())} disabled={busy !== null}>Clear selection</Button>
              <Button loading={busy === "clear"} disabled={busy !== null || badDates.length > 0 || tooMany} onClick={() => void clearSelected()}>
                Mark {number(selectedRows.length)} selected as cleared
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** "125000.00" -> "₹1,25,000.00"; a negative statement balance is an overdraft. */
function statementText(v: string): string {
  const p = tryPaise(v) ?? 0n;
  return p < 0n ? `${money(fromPaise(-p))} overdrawn` : money(fromPaise(p));
}

function Summary({ data }: { data: Reconciliation }) {
  const items: { label: string; hint: string; value: ReactNode; strong?: boolean }[] = [
    { label: "Opening balance", hint: "Counts as already cleared", value: <DrCrText value={data.opening_balance} /> },
    { label: "Cleared balance", hint: "Opening balance + cleared entries", value: <DrCrText value={data.cleared_balance} /> },
    { label: "Uncleared deposits", hint: "Money in, not ticked yet", value: <span className="num">{money(data.uncleared_deposits)}</span> },
    { label: "Uncleared payments", hint: "Money out, not ticked yet", value: <span className="num">{money(data.uncleared_payments)}</span> },
    { label: "Book balance", hint: "What your books show", value: <DrCrText value={data.book_balance} />, strong: true },
  ];
  return (
    <Card className="p-4!">
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-3 sm:gap-y-4 lg:grid-cols-5">
        {items.map((it) => (
          <div key={it.label} className="flex items-baseline justify-between gap-3 sm:block">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">{it.label}</dt>
            <dd className={clsx("text-base font-semibold text-ink sm:mt-1 sm:text-xl", it.strong && "text-brand-800")}>{it.value}</dd>
            <dd className="mt-0.5 hidden text-xs text-muted sm:block">{it.hint}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 border-t border-line-soft pt-3 text-xs text-muted">
        As of {date(data.as_of)}. Cleared balance = opening balance + the entries you have ticked as cleared. Book balance = cleared balance + uncleared deposits − uncleared payments.
      </p>
    </Card>
  );
}

/** Header checkbox with a real "some selected" state. */
function SelectAllBox({ checked, indeterminate, disabled, label, onChange }: {
  checked: boolean; indeterminate: boolean; disabled?: boolean; label: string; onChange: (on: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return (
    <label className="flex h-10 w-10 cursor-pointer items-center justify-center">
      <input ref={ref} type="checkbox" className="h-4 w-4 accent-brand-600" checked={checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

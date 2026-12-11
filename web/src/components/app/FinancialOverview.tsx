"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, Banknote, Boxes, CheckCircle2, Info, Landmark, Lock, PiggyBank, Receipt, Scale, ShoppingCart,
  TrendingDown, TrendingUp, Users, Wallet,
} from "lucide-react";
import { Alert, Card, CardHeader, EmptyState } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { date, number } from "@/lib/format";
import type { DrCr } from "@/lib/books/types";
import { DrCrText, PaymentBadge, StatusBadge } from "@/components/books/shared";
import { fmtMoney, fyLabel, isNegative } from "@/components/books/reports/format";
import { CompareBars, MonthlyChart } from "./DashboardCharts";
import type { DashboardData } from "./types";
import { useWorkspace } from "./workspace";

/** The `available: true` shape of the dashboard's financial block. */
export type Financials = Extract<NonNullable<DashboardData["financials"]>, { available: true }>;

/** "-350.00" -> 350.00 Cr, "120.00" -> 120.00 Dr. String handling only: the server already did the arithmetic. */
function toDrCr(v: string): DrCr {
  return isNegative(v) ? { amount: v.slice(1), side: "Cr" } : { amount: v, side: "Dr" };
}

interface Kpi {
  key: string; label: string; value: string; sub?: ReactNode; icon: ReactNode; chip: string; negative?: boolean; href?: string; permission?: string;
}

function kpis(f: Financials): Kpi[] {
  const loss = isNegative(f.net_profit);
  return [
    { key: "sales", label: "Sales", value: fmtMoney(f.sales), sub: <>This month <span className="num">{fmtMoney(f.sales_this_month)}</span></>,
      icon: <TrendingUp size={18} aria-hidden />, chip: "bg-[#e8f1fc] text-[#1f6bc2]", href: "/app/reports/financial", permission: "report_financial:view" },
    { key: "purchases", label: "Purchases", value: fmtMoney(f.purchases), sub: <>This month <span className="num">{fmtMoney(f.purchases_this_month)}</span></>,
      icon: <ShoppingCart size={18} aria-hidden />, chip: "bg-[#fdeee6] text-[#b4501c]", href: "/app/reports/financial", permission: "report_financial:view" },
    { key: "gross", label: isNegative(f.gross_profit) ? "Gross loss" : "Gross profit", value: fmtMoney(f.gross_profit), negative: isNegative(f.gross_profit),
      sub: "Sales minus the cost of goods sold", icon: <Scale size={18} aria-hidden />, chip: "bg-brand-50 text-brand-700",
      href: "/app/reports/financial", permission: "report_financial:view" },
    { key: "net", label: loss ? "Net loss" : "Net profit", value: fmtMoney(f.net_profit), negative: loss,
      sub: "Gross profit after other income and expenses",
      icon: loss ? <TrendingDown size={18} aria-hidden /> : <PiggyBank size={18} aria-hidden />, chip: loss ? "bg-danger-50 text-danger-700" : "bg-brand-50 text-brand-700",
      href: "/app/reports/financial", permission: "report_financial:view" },
  ];
}

/** A titled block inside the overview, linked to its report when the role may open it. */
function Panel({ title, icon, href, children }: { title: string; icon: ReactNode; href?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-line-soft p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><span className="text-brand-700">{icon}</span>{title}</h3>
        {href && <Link href={href} className="text-xs font-semibold text-brand-700 underline-offset-2 hover:underline">Details</Link>}
      </div>
      {children}
    </div>
  );
}

const rowIcon = (node: ReactNode) => <span className="text-muted">{node}</span>;

/** Honest financial block: real figures from the books, an invitation when the books are empty, a lock for roles without access. */
export function FinancialOverview({ financials, restricted }: Pick<DashboardData, "financials"> & { restricted: boolean }) {
  const { can, writable } = useWorkspace();

  if (restricted || financials === null) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <Lock size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <div>
            <h2 className="text-base font-semibold text-ink">Financial overview</h2>
            <p className="mt-0.5 text-sm text-muted">Financial figures are visible to roles with report access.</p>
          </div>
        </div>
      </Card>
    );
  }

  if (!financials.available) {
    return (
      <Card>
        <CardHeader title="Financial overview" />
        <div className="flex items-start gap-3 rounded-md border border-[#c9ddef] bg-info-50 px-4 py-3 text-sm text-ink-soft">
          <Info size={18} className="mt-0.5 shrink-0 text-info-600" aria-hidden />
          <p><span className="font-semibold text-ink">No figures yet. </span>{financials.reason}</p>
        </div>
      </Card>
    );
  }

  const f = financials;
  const period = (
    <span className="num">{fyLabel(f.period.label)} · {date(f.period.from)} – {date(f.period.to)}</span>
  );

  if (!f.has_transactions) {
    return (
      <section aria-labelledby="fin-heading">
        <Card>
          <CardHeader title={<span id="fin-heading">Financial overview</span>} description={period} />
          <EmptyState
            title="Your books are empty"
            description="Create your first invoice or add your opening balances. Sales, purchases, cash, profit and GST figures appear here as soon as there are entries."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {can("sales_invoice:create") && (writable
                  ? <ButtonLink href="/app/sales/invoices/new">Create your first invoice</ButtonLink>
                  : <span className="text-sm text-muted">Creating invoices is turned off while your subscription is read-only.</span>)}
                {can("ledger:view") && <ButtonLink href="/app/accounting/ledgers" variant="secondary">Add opening balances</ButtonLink>}
              </div>
            }
          />
        </Card>
      </section>
    );
  }

  return (
    <section aria-labelledby="fin-heading">
      <Card>
        <CardHeader title={<span id="fin-heading">Financial overview</span>} description={period} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {kpis(f).map((k) => {
            const body = (
              <div className="flex h-full items-start gap-3 rounded-lg border border-line-soft p-4">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${k.chip}`}>{k.icon}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium uppercase tracking-wide text-muted">{k.label}</span>
                  <span className={`num mt-0.5 block text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl ${k.negative ? "text-danger-700" : "text-ink"}`}>{k.value}</span>
                  {k.sub && <span className="mt-0.5 block text-xs text-muted">{k.sub}</span>}
                </span>
              </div>
            );
            return k.href && k.permission && can(k.permission)
              ? <Link key={k.key} href={k.href} className="block min-w-0 rounded-lg transition-colors hover:bg-brand-50/40">{body}</Link>
              : <div key={k.key} className="min-w-0">{body}</div>;
          })}
        </div>

        {f.monthly.length > 0 && <div className="mt-4 rounded-lg border border-line-soft p-4"><MonthlyChart rows={f.monthly} /></div>}

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <Panel title="Who owes whom" icon={<Users size={16} aria-hidden />} href={can("report_sales:view") ? "/app/reports/sales" : undefined}>
            <CompareBars rows={[
              { key: "rec", label: "Customers owe you", icon: rowIcon(<ArrowDownLeft size={15} aria-hidden />), value: f.receivables,
                note: f.overdue_documents > 0
                  ? <span className="inline-flex items-center gap-1 font-medium text-warn-600"><AlertTriangle size={13} aria-hidden /><span className="num">{fmtMoney(f.overdue_receivables)}</span> overdue on {number(f.overdue_documents)} invoice{f.overdue_documents === 1 ? "" : "s"}</span>
                  : <span className="inline-flex items-center gap-1"><CheckCircle2 size={13} className="text-brand-600" aria-hidden />Nothing past its due date</span> },
              { key: "pay", label: "You owe suppliers", icon: rowIcon(<ArrowUpRight size={15} aria-hidden />), value: f.payables },
            ]} />
          </Panel>

          <Panel title="GST this year" icon={<Receipt size={16} aria-hidden />} href={can("gst_report:view") ? "/app/taxation/gst-dashboard" : undefined}>
            <CompareBars rows={[
              { key: "out", label: "GST on your sales", icon: rowIcon(<ArrowUpRight size={15} aria-hidden />), value: f.gst_output_tax },
              { key: "in", label: "GST on your purchases", icon: rowIcon(<ArrowDownLeft size={15} aria-hidden />), value: f.gst_input_tax },
            ]} />
            <p className="mt-3 rounded-md bg-canvas px-3 py-2 text-sm text-ink-soft">
              {isNegative(f.gst_net_payable)
                ? <>Input tax is more than output tax by <span className="num font-semibold text-ink">{fmtMoney(f.gst_net_payable.slice(1))}</span>: credit you may carry forward.</>
                : <>Net GST payable: <span className="num font-semibold text-ink">{fmtMoney(f.gst_net_payable)}</span></>}
              <span className="block text-xs text-muted">Worked out from your books. Not a GST return.</span>
            </p>
          </Panel>

          <Panel title="Cash, bank & stock" icon={<Wallet size={16} aria-hidden />} href={can("stock:view") ? "/app/inventory/stock" : undefined}>
            <CompareBars rows={[
              { key: "cash", label: "Cash in hand", icon: rowIcon(<Banknote size={15} aria-hidden />), value: f.cash,
                note: isNegative(f.cash) ? "Credit balance: check your cash entries." : undefined },
              { key: "bank", label: "Bank accounts", icon: rowIcon(<Landmark size={15} aria-hidden />), value: f.bank,
                note: isNegative(f.bank) ? "Credit balance (overdraft, or check your entries)." : undefined },
              { key: "stock", label: "Stock value", icon: rowIcon(<Boxes size={15} aria-hidden />), value: f.stock_value,
                note: isNegative(f.stock_value) ? "Some products show negative stock: post the purchase bills or adjust stock." : "At weighted average cost, before GST" },
            ]} />
          </Panel>
        </div>

        <p className="mt-3 text-xs text-muted">
          Figures are taken from your posted entries{f.profit_before_stock_adjustment ? "; profit is before any stock valuation" : "; profit includes opening and closing stock at weighted average cost"}. They have not been audited.
        </p>
      </Card>
    </section>
  );
}

/** Warning strip shown above the overview when invoices are past their due date. */
export function OverdueAlert({ financials }: { financials: DashboardData["financials"] }) {
  const { can } = useWorkspace();
  if (!financials || !financials.available || financials.overdue_documents <= 0) return null;
  const n = financials.overdue_documents;
  return (
    <Alert tone="warning" title={`${number(n)} invoice${n === 1 ? " is" : "s are"} overdue`}
      actions={can("report_sales:view") ? <Link href="/app/reports/sales" className="text-sm font-semibold underline underline-offset-2">View receivables ageing</Link> : undefined}>
      <span className="num">{fmtMoney(financials.overdue_receivables)}</span> is past its due date and still unpaid.
    </Alert>
  );
}

/** Last five sales documents. */
export function RecentInvoices({ financials }: { financials: DashboardData["financials"] }) {
  const { can, writable } = useWorkspace();
  if (!financials || !financials.available) return null;
  if (!financials.has_transactions && financials.recent_invoices.length === 0) return null;
  const link = can("sales_invoice:view");
  const items = financials.recent_invoices;
  return (
    <Card padded={false}>
      <div className="px-5 pt-5">
        <CardHeader title="Recent invoices" actions={link ? <Link href="/app/sales/invoices" className="text-sm font-semibold text-brand-700 underline-offset-2 hover:underline">View all</Link> : undefined} />
      </div>
      {items.length === 0 ? (
        <div className="px-5 pb-5 text-sm text-muted">
          No invoices yet.{" "}
          {can("sales_invoice:create") && writable && <Link href="/app/sales/invoices/new" className="font-medium text-brand-700 underline underline-offset-2">Create one</Link>}
        </div>
      ) : (
        <ul className="divide-y divide-line-soft border-t border-line-soft">
          {items.map((d) => {
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{d.number ?? "Draft invoice"}</span>
                  <span className="num block truncate text-xs text-muted">{d.party_name ?? "—"} · {date(d.invoice_date)}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="num text-sm font-medium text-ink">{fmtMoney(d.grand_total)}</span>
                  {d.status === "posted" ? <PaymentBadge status={d.payment_status} overdue={d.overdue} /> : <StatusBadge status={d.status} />}
                </span>
              </>
            );
            return (
              <li key={d.id}>
                {link
                  ? <Link href={`/app/sales/invoices/${d.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-canvas">{body}</Link>
                  : <div className="flex items-center gap-3 px-5 py-3">{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Cash in hand and each bank account with its closing balance. */
export function BankAndCash({ financials }: { financials: DashboardData["financials"] }) {
  const { can } = useWorkspace();
  if (!financials || !financials.available) return null;
  const link = can("ledger:view");
  return (
    <Card padded={false}>
      <div className="px-5 pt-5"><CardHeader title="Bank & cash" description="Closing balances from your books" /></div>
      <ul className="divide-y divide-line-soft border-t border-line-soft">
        <li className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
          <span className="font-medium text-ink">Cash in hand</span>
          <DrCrText value={toDrCr(financials.cash)} className="font-medium" />
        </li>
        {financials.bank_accounts.map((b) => (
          <li key={b.id}>
            {link ? (
              <Link href={`/app/accounting/ledgers/${b.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-canvas">
                <span className="min-w-0 truncate font-medium text-brand-700">{b.name}</span>
                <DrCrText value={b.balance} className="font-medium" />
              </Link>
            ) : (
              <div className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0 truncate font-medium text-ink">{b.name}</span>
                <DrCrText value={b.balance} className="font-medium" />
              </div>
            )}
          </li>
        ))}
        {financials.bank_accounts.length === 0 && (
          <li className="px-5 py-3 text-sm text-muted">
            No bank account yet.{" "}
            {link && <Link href="/app/accounting/ledgers" className="font-medium text-brand-700 underline underline-offset-2">Add one under Ledgers</Link>}
          </li>
        )}
      </ul>
    </Card>
  );
}

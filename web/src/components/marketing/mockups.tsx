import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import { Bar, MCheck, MPanel, MTag } from "./mockup-parts";

const NAV = ["Dashboard", "Business", "Sales", "Purchase", "Accounting", "GST", "Reports", "Settings"];
const BARS = [38, 54, 46, 70, 62, 82, 58, 90];

/** Hero illustration: dashboard shell with company/branch switcher, KPI placeholders and a setup checklist. */
export function DashboardMockup() {
  return (
    <div className="flex bg-white text-ink-soft">
      <div className="hidden w-32 shrink-0 border-r border-line-soft bg-canvas p-2 sm:block">
        <div className="mb-3 px-2 pt-1"><Bar w="70%" tone="brand" h="h-3" /></div>
        <ul className="space-y-0.5">
          {NAV.map((n, i) => (
            <li key={n} className={clsx("rounded px-2 py-1.5 text-[11px]", i === 0 ? "bg-brand-50 font-semibold text-brand-800" : "text-ink-soft")}>{n}</li>
          ))}
        </ul>
      </div>

      <div className="min-w-0 flex-1 p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-ink-soft">Your business <ChevronDown className="h-3 w-3" /></span>
            <span className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-ink-soft">Head office <ChevronDown className="h-3 w-3" /></span>
          </div>
          <span className="h-6 w-6 shrink-0 rounded-full bg-line" />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {["Sales", "Purchases", "Receivables", "Payables"].map((k) => (
            <div key={k} className="rounded-md border border-line-soft p-2.5">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">{k}</p>
              <div className="mt-2"><Bar w="62%" tone="ink" h="h-3" /></div>
            </div>
          ))}
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-5">
          <MPanel title="Sales and purchases by month" className="md:col-span-3">
            <div className="flex h-24 items-end gap-1.5">
              {BARS.map((h, i) => (
                <span key={i} className={clsx("w-full rounded-t", i % 2 ? "bg-brand-200" : "bg-brand-500")} style={{ height: `${h}%` }} />
              ))}
            </div>
          </MPanel>
          <MPanel title="Getting started" className="md:col-span-2">
            <ul>
              <MCheck done>Business details</MCheck>
              <MCheck done>GST registration</MCheck>
              <MCheck>Create first invoice</MCheck>
            </ul>
          </MPanel>
        </div>
      </div>
    </div>
  );
}

const TREE: { group: string; children: string[] }[] = [
  { group: "Capital Account", children: ["Reserves & Surplus"] },
  { group: "Current Assets", children: ["Bank Accounts", "Cash-in-Hand", "Sundry Debtors"] },
  { group: "Current Liabilities", children: ["Duties & Taxes", "Sundry Creditors"] },
  { group: "Sales Accounts", children: [] },
  { group: "Purchase Accounts", children: [] },
  { group: "Indirect Expenses", children: [] },
];

/** Standard chart of accounts (real default group names) plus the items that were created automatically. */
export function WorkspaceMockup() {
  return (
    <div className="grid gap-3 bg-white p-3 sm:grid-cols-5 sm:p-4">
      <MPanel title="Account groups (created for you)" className="sm:col-span-3">
        <ul className="space-y-1.5">
          {TREE.map((t) => (
            <li key={t.group}>
              <p className="text-[11px] font-semibold text-ink">{t.group}</p>
              {t.children.length > 0 && (
                <ul className="ml-3 mt-0.5 border-l border-line-soft pl-2.5">
                  {t.children.map((c) => <li key={c} className="py-0.5 text-[11px] text-ink-soft">{c}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </MPanel>
      <div className="space-y-3 sm:col-span-2">
        <MPanel title="Also set up automatically">
          <ul>
            <MCheck done>Default ledgers</MCheck>
            <MCheck done>Voucher types</MCheck>
            <MCheck done>Units of measure</MCheck>
            <MCheck done>Financial year</MCheck>
            <MCheck done>Company and head office</MCheck>
          </ul>
        </MPanel>
        <MPanel>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-ink">Free trial</span>
            <MTag tone="brand">Started</MTag>
          </div>
        </MPanel>
      </div>
    </div>
  );
}

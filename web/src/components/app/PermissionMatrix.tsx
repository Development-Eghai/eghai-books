"use client";

import clsx from "clsx";
import { Check, Minus } from "lucide-react";
import { Fragment, useMemo } from "react";
import { titleCase } from "@/lib/format";
import type { Catalogue } from "./types";

/** How resources are grouped on screen. Resources missing here land in "Other" so new backend resources still show up. */
const GROUPS: { label: string; keys: string[] }[] = [
  { label: "Workspace & settings", keys: ["dashboard", "dashboard_financials", "company", "gst_settings", "users", "roles", "subscription", "billing", "support", "audit"] },
  { label: "Customers & suppliers", keys: ["customer", "supplier"] },
  { label: "Accounting", keys: ["ledger", "voucher", "banking", "expense", "voucher_settings"] },
  { label: "Sales", keys: ["sales_invoice", "quotation", "sales_order", "credit_note", "receipt"] },
  { label: "Purchase", keys: ["purchase_bill", "purchase_order", "debit_note", "payment"] },
  { label: "Inventory", keys: ["product", "stock", "warehouse", "barcode", "serial"] },
  { label: "Reports & taxation", keys: ["gst_report", "report_financial", "report_sales", "report_purchase", "report_stock"] },
];

const ACTION_LABEL: Record<string, string> = {
  view: "View", create: "Create", edit: "Edit", approve: "Approve", cancel: "Cancel", delete_draft: "Delete draft",
  export: "Export", print: "Print", manage: "Manage",
};

interface Props {
  catalogue: Catalogue;
  /** permission codes like "customer:view"; "*" means everything */
  value: string[];
  /** omit for a read-only matrix */
  onChange?: (next: string[]) => void;
  idPrefix?: string;
}

/**
 * Resource x action grid. `manage` on a resource implies every action on it (server rule), so those cells render as
 * checked-and-locked while manage is on; the underlying selections are kept in case manage is switched off again.
 */
export function PermissionMatrix({ catalogue, value, onChange, idPrefix = "pm" }: Props) {
  const granted = useMemo(() => new Set(value), [value]);
  const all = granted.has("*");
  const editable = !!onChange;
  const actions = catalogue.actions;

  const sections = useMemo(() => {
    const known = new Set(GROUPS.flatMap((g) => g.keys));
    const byKey = new Map(catalogue.resources.map((r) => [r.key, r]));
    const out = GROUPS.map((g) => ({ label: g.label, rows: g.keys.map((k) => byKey.get(k)).filter((r): r is { key: string; label: string } => !!r) }));
    const other = catalogue.resources.filter((r) => !known.has(r.key));
    if (other.length) out.push({ label: "Other", rows: other });
    return out.filter((s) => s.rows.length > 0);
  }, [catalogue.resources]);

  const toggle = (code: string) => {
    if (!onChange) return;
    const next = new Set(value);
    if (next.has(code)) next.delete(code); else next.add(code);
    onChange([...next].sort());
  };
  const toggleRow = (resource: string) => {
    if (!onChange) return;
    const codes = actions.map((a) => `${resource}:${a}`);
    const everyOn = codes.every((c) => granted.has(c));
    const next = new Set(value);
    codes.forEach((c) => (everyOn ? next.delete(c) : next.add(c)));
    onChange([...next].sort());
  };
  const toggleColumn = (action: string) => {
    if (!onChange) return;
    const codes = catalogue.resources.map((r) => `${r.key}:${action}`);
    const everyOn = codes.every((c) => granted.has(c));
    const next = new Set(value);
    codes.forEach((c) => (everyOn ? next.delete(c) : next.add(c)));
    onChange([...next].sort());
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="bg-canvas">
            <th scope="col" className="sticky left-0 z-10 bg-canvas px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted">Area</th>
            {actions.map((a) => (
              <th key={a} scope="col" className="px-1.5 py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted">
                {editable ? (
                  <button type="button" onClick={() => toggleColumn(a)} className="rounded px-1 hover:text-ink focus-visible:outline-2" title={`Toggle ${ACTION_LABEL[a] ?? titleCase(a)} for every area`}>
                    {ACTION_LABEL[a] ?? titleCase(a)}
                  </button>
                ) : ACTION_LABEL[a] ?? titleCase(a)}
              </th>
            ))}
            {editable && <th scope="col" className="px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted">All</th>}
          </tr>
        </thead>
        <tbody>
          {sections.map((sec) => (
            <Fragment key={sec.label}>
              <tr><th colSpan={actions.length + (editable ? 2 : 1)} scope="colgroup" className="bg-canvas/60 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted">{sec.label}</th></tr>
              {sec.rows.map((r) => {
                const manage = all || granted.has(`${r.key}:manage`);
                return (
                  <tr key={r.key} className="border-t border-line-soft">
                    <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-1.5 text-left font-normal text-ink">{r.label}</th>
                    {actions.map((a) => {
                      const code = `${r.key}:${a}`;
                      const on = all || granted.has(code) || (a !== "manage" && manage);
                      const locked = all || (a !== "manage" && manage);
                      const id = `${idPrefix}-${r.key}-${a}`;
                      return (
                        <td key={a} className="px-1.5 py-1.5 text-center">
                          {editable ? (
                            <input
                              id={id} type="checkbox" checked={on} disabled={locked} onChange={() => toggle(code)}
                              aria-label={`${r.label}: ${ACTION_LABEL[a] ?? a}`}
                              className={clsx("h-4 w-4 cursor-pointer accent-brand-600", locked && "cursor-not-allowed opacity-50")}
                            />
                          ) : on ? <Check size={15} className="mx-auto text-brand-600" aria-label="Allowed" /> : <Minus size={13} className="mx-auto text-line" aria-label="Not allowed" />}
                        </td>
                      );
                    })}
                    {editable && (
                      <td className="px-2 py-1.5 text-center">
                        <button type="button" onClick={() => toggleRow(r.key)} className="rounded px-1.5 py-0.5 text-xs text-brand-700 hover:bg-brand-50" aria-label={`Toggle every action for ${r.label}`}>Toggle</button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

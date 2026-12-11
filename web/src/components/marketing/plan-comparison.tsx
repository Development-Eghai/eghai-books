"use client";

import { Check, Minus } from "lucide-react";
import { Table, TableWrap, Th } from "@/components/ui/layout";
import { limit, megabytes } from "@/lib/format";
import type { PublicPlan } from "@/lib/types";

interface Row { key: string; label: string }

/** Rows are the union of every plan's feature labels, grouped by the API's `group`, in first-seen order. */
function featureGroups(plans: PublicPlan[]): { group: string; rows: Row[] }[] {
  const groups = new Map<string, Map<string, Row>>();
  for (const p of plans) {
    for (const f of p.features) {
      const g = f.group || "Other";
      if (!groups.has(g)) groups.set(g, new Map());
      const rows = groups.get(g)!;
      if (!rows.has(f.key)) rows.set(f.key, { key: f.key, label: f.label });
    }
  }
  return [...groups.entries()].map(([group, rows]) => ({ group, rows: [...rows.values()] }));
}

const rowHead = "sticky left-0 z-10 border-b border-line-soft bg-white px-3 py-2.5 text-left align-top text-sm font-normal text-ink";
const cell = "border-b border-line-soft px-3 py-2.5 text-center align-middle text-sm text-ink";

export function PlanComparison({ plans }: { plans: PublicPlan[] }) {
  const groups = featureGroups(plans);
  const span = plans.length + 1;

  const limitRows: { label: string; value: (p: PublicPlan) => string }[] = [
    { label: "Free trial", value: (p) => (p.trial_days ? `${p.trial_days} days` : "—") },
    { label: "Users", value: (p) => limit(p.limits.users) },
    { label: "Storage", value: (p) => megabytes(p.limits.storage_mb) },
  ];

  // `relative` makes the scroll container the containing block for the sr-only labels, so they cannot widen the page.
  return (
    <TableWrap className="relative">
      <Table>
        <caption className="sr-only">Comparison of plan limits and features</caption>
        <thead>
          <tr>
            <Th className="sticky left-0 z-10">Plan</Th>
            {plans.map((p) => <Th key={p.id} className="text-center">{p.name}</Th>)}
          </tr>
        </thead>
        <tbody>
          <tr><th scope="colgroup" colSpan={span} className="bg-canvas px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">Limits</th></tr>
          {limitRows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className={rowHead}>{r.label}</th>
              {plans.map((p) => <td key={p.id} className={`${cell} num`}>{r.value(p)}</td>)}
            </tr>
          ))}
          {groups.map((g) => (
            <GroupRows key={g.group} group={g.group} rows={g.rows} plans={plans} span={span} />
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}

function GroupRows({ group, rows, plans, span }: { group: string; rows: Row[]; plans: PublicPlan[]; span: number }) {
  return (
    <>
      <tr><th scope="colgroup" colSpan={span} className="bg-canvas px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft">{group}</th></tr>
      {rows.map((r) => (
        <tr key={r.key}>
          <th scope="row" className={rowHead}>{r.label}</th>
          {plans.map((p) => {
            const has = p.features.some((f) => f.key === r.key);
            return (
              <td key={p.id} className={cell}>
                {has ? <Check className="mx-auto h-4 w-4 text-brand-700" aria-hidden="true" /> : <Minus className="mx-auto h-4 w-4 text-line" aria-hidden="true" />}
                <span className="sr-only">{has ? "Included" : "Not included"}</span>
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

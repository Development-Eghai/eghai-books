"use client";

import { useState } from "react";
import { PageHeader, Tabs } from "@/components/ui/layout";
import { RequirePermission } from "@/components/app/helpers";
import type { DocDirection } from "@/lib/books/types";
import { AgeingReport } from "./AgeingReport";
import { RegisterReport } from "./RegisterReport";

type Tab = "ageing" | "register";

const TEXT = {
  sale: {
    permission: "report_sales:view", what: "sales reports", title: "Sales Reports",
    description: "Who owes you money and for how long, and every sales document in a period. Figures come from your posted invoices and receipts.",
    tabs: [{ key: "ageing", label: "Receivables ageing" }, { key: "register", label: "Sales register" }] as { key: Tab; label: string }[],
  },
  purchase: {
    permission: "report_purchase:view", what: "purchase reports", title: "Purchase Reports",
    description: "What you owe suppliers and for how long, and every purchase bill in a period. Figures come from your posted bills and payments.",
    tabs: [{ key: "ageing", label: "Payables ageing" }, { key: "register", label: "Purchase register" }] as { key: Tab; label: string }[],
  },
} as const;

/** `/app/reports/sales` (direction "sale") and `/app/reports/purchase` (direction "purchase"). */
export function TradeReports({ direction }: { direction: DocDirection }) {
  const t = TEXT[direction];
  const [tab, setTab] = useState<Tab>("ageing");
  return (
    <RequirePermission permission={t.permission} what={t.what}>
      <div className="print:hidden"><PageHeader title={t.title} description={t.description} /></div>
      <Tabs className="mb-4 print:hidden" tabs={t.tabs} value={tab} onChange={setTab} />
      <div role="tabpanel" aria-label={t.tabs.find((x) => x.key === tab)?.label}>
        {tab === "ageing" ? <AgeingReport direction={direction} /> : <RegisterReport direction={direction} />}
      </div>
    </RequirePermission>
  );
}

"use client";

import { useState } from "react";
import { PageHeader, Tabs } from "@/components/ui/layout";
import { currentFinancialYear, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import { todayISO } from "@/components/books/shared";
import { AsOfPicker, PeriodPicker, PrintButton } from "./common";
import { BalanceSheetView } from "./BalanceSheetView";
import { ProfitLossView } from "./ProfitLossView";
import { TrialBalanceView } from "./TrialBalanceView";
import type { Period } from "./format";

type Tab = "trial" | "pl" | "bs";
const TABS: { key: Tab; label: string }[] = [
  { key: "trial", label: "Trial Balance" },
  { key: "pl", label: "Profit & Loss" },
  { key: "bs", label: "Balance Sheet" },
];

function Inner() {
  const { ws } = useWorkspace();
  const [tab, setTab] = useState<Tab>("trial");
  const [period, setPeriod] = useState<Period>(() => {
    const fy = currentFinancialYear(ws.company?.fy_start_month ?? 4);
    return { kind: "fy", from: fy.from.toISOString().slice(0, 10), to: fy.to.toISOString().slice(0, 10) };
  });
  const [asOf, setAsOf] = useState(() => todayISO());

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Financial Reports"
          description="Trial balance, profit and loss and balance sheet, prepared from your posted entries. They have not been audited."
          actions={<PrintButton />}
        />
      </div>

      <Tabs className="mb-4 print:hidden" tabs={TABS} value={tab} onChange={setTab} />

      <div className="mb-5 print:hidden">
        {tab === "bs" ? <AsOfPicker value={asOf} onChange={setAsOf} /> : <PeriodPicker value={period} onChange={setPeriod} />}
      </div>

      <div role="tabpanel" aria-label={TABS.find((t) => t.key === tab)?.label}>
        {tab === "trial" && <TrialBalanceView period={period} />}
        {tab === "pl" && <ProfitLossView period={period} />}
        {tab === "bs" && <BalanceSheetView asOf={asOf} />}
      </div>
    </>
  );
}

export function FinancialReports() {
  return (
    <RequirePermission permission="report_financial:view" what="financial reports">
      <Inner />
    </RequirePermission>
  );
}

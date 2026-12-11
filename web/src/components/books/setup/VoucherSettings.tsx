"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader, Tabs } from "@/components/ui/layout";
import { ReadOnlyNotice, RequirePermission } from "@/components/app/helpers";
import { FinancialYearsTab } from "./FinancialYearsTab";
import { NumberingTab } from "./NumberingTab";

type TabKey = "numbering" | "years";

/** `/app/settings/voucher`: numbering series and financial years. Reads `?tab=years` so other screens can link straight to a tab. */
export function VoucherSettings() {
  const params = useSearchParams();
  const [tab, setTab] = useState<TabKey>(params.get("tab") === "years" ? "years" : "numbering");

  return (
    <>
      <PageHeader
        title="Voucher Settings"
        description="How your documents are numbered, and which financial years are open for new entries."
      />
      <RequirePermission permission="voucher_settings:view" what="voucher settings">
        <ReadOnlyNotice />
        <Tabs<TabKey>
          className="mb-5"
          value={tab} onChange={setTab}
          tabs={[{ key: "numbering", label: "Numbering" }, { key: "years", label: "Financial years" }]}
        />
        <div role="tabpanel" aria-label={tab === "numbering" ? "Numbering" : "Financial years"}>
          {tab === "numbering" ? <NumberingTab /> : <FinancialYearsTab />}
        </div>
      </RequirePermission>
    </>
  );
}

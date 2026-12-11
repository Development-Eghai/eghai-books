"use client";

import { useState } from "react";
import { PageHeader, Tabs } from "@/components/ui/layout";
import { NoAccess, RequirePermission } from "@/components/app/helpers";
import { useWorkspace } from "@/components/app/workspace";
import type { DocDirection } from "@/lib/books/types";
import { RegisterReport } from "./RegisterReport";

function Inner() {
  const { can } = useWorkspace();
  // The register data endpoints are gated by the sales / purchase report permissions, not by gst_report:view.
  const available: { key: DocDirection; label: string }[] = [
    ...(can("report_sales:view") ? [{ key: "sale" as const, label: "Sales" }] : []),
    ...(can("report_purchase:view") ? [{ key: "purchase" as const, label: "Purchase" }] : []),
  ];
  const [tab, setTab] = useState<DocDirection>(available[0]?.key ?? "sale");
  const active = available.some((a) => a.key === tab) ? tab : available[0]?.key;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Sales & Purchase Registers"
          description="Every sales document or purchase bill in a period with taxable value and each tax head. A working summary of your books to help you prepare returns; nothing here is filed."
        />
      </div>
      {!active ? (
        <NoAccess what="the sales and purchase registers" permission="report_sales:view or report_purchase:view" />
      ) : (
        <>
          <Tabs className="mb-4 print:hidden" tabs={available} value={active} onChange={setTab} />
          <div role="tabpanel" aria-label={`${available.find((a) => a.key === active)?.label} register`}>
            <RegisterReport key={active} direction={active} />
          </div>
        </>
      )}
    </>
  );
}

export function GstRegisters() {
  return <RequirePermission permission="gst_report:view" what="GST reports"><Inner /></RequirePermission>;
}

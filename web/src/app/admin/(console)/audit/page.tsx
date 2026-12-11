"use client";

import { Suspense } from "react";
import { PageSpinner } from "@/components/ui/layout";
import { AuditViewer } from "@/components/admin/audit-viewer";

export default function AuditPage() {
  return (
    <Suspense fallback={<PageSpinner label="Loading audit log…" />}>
      <AuditViewer />
    </Suspense>
  );
}

"use client";

import { Suspense } from "react";
import { PageHeader, PageSpinner } from "@/components/ui/layout";
import { ClientsDirectory } from "@/components/admin/clients-directory";
import { RequirePermission } from "@/components/admin/ui";

export default function ClientsPage() {
  return (
    <RequirePermission perm="clients.read">
      <PageHeader title="Clients" description="Every registered business. Search, filter and open a client to manage its subscription, licence and account." />
      <Suspense fallback={<PageSpinner label="Loading clients…" />}>
        <ClientsDirectory />
      </Suspense>
    </RequirePermission>
  );
}

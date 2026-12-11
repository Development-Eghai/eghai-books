"use client";

import { Suspense, use } from "react";
import { PageSpinner } from "@/components/ui/layout";
import { ClientProfile } from "@/components/admin/client-profile";

// Next 16: `params` is a Promise; unwrap it with React's `use()` in client components.
export default function ClientProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={<PageSpinner label="Loading client…" />}>
      <ClientProfile id={id} />
    </Suspense>
  );
}

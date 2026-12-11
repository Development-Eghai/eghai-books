"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAdmin } from "@/lib/session";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { AdminShell } from "@/components/admin/admin-shell";

/** Gated console shell. 401 -> /admin/login; admins who still have to enrol in 2-step sign-in -> /admin/setup-2fa. */
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { admin, error, isLoading, unauthenticated, mutate } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const mustEnrol = !!admin?.requires_2fa_enrolment;

  useEffect(() => {
    if (unauthenticated) router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`);
    else if (mustEnrol) router.replace("/admin/setup-2fa");
  }, [unauthenticated, mustEnrol, pathname, router]);

  if (error && !unauthenticated) {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <Alert tone="danger" title="The admin console could not be loaded" actions={<Button size="sm" variant="secondary" onClick={() => void mutate()}>Try again</Button>}>
          {error.message}
        </Alert>
      </div>
    );
  }
  if (isLoading || unauthenticated || !admin || mustEnrol) {
    return <div className="min-h-screen bg-canvas"><PageSpinner label="Checking your admin session…" /></div>;
  }
  return <AdminShell admin={admin}>{children}</AdminShell>;
}

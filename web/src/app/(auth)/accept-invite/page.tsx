import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { AcceptInviteView } from "@/components/auth/accept-invite-view";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = {
  title: "Accept invitation",
  robots: { index: false, follow: false },
};

export default function AcceptInvitePage() {
  return (
    <AuthCard title="Accept your invitation">
      <Suspense fallback={<PageSpinner label="Loading…" />}>
        <AcceptInviteView />
      </Suspense>
    </AuthCard>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { VerifyEmailView } from "@/components/auth/verify-email-view";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

export default function VerifyEmailPage() {
  return (
    <AuthCard title="Email verification">
      <Suspense fallback={<PageSpinner label="Loading…" />}>
        <VerifyEmailView />
      </Suspense>
    </AuthCard>
  );
}

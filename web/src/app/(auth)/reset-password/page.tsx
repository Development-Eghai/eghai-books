import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password" description="Pick a strong password you do not use anywhere else.">
      <Suspense fallback={<PageSpinner label="Loading…" />}>
        <ResetPasswordForm />
      </Suspense>
    </AuthCard>
  );
}

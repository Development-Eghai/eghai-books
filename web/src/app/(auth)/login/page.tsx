import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { PageSpinner } from "@/components/ui/layout";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your eGhai Books account.",
};

export default function LoginPage() {
  return (
    <AuthCard title="Sign in to eGhai Books" description="Welcome back. Enter your details to continue to your books.">
      <Suspense fallback={<PageSpinner label="Loading…" />}>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}

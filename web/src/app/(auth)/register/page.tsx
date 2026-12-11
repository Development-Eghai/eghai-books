import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterWizard } from "@/components/auth/wizard/wizard";
import { Skeleton } from "@/components/ui/layout";

export const metadata: Metadata = {
  title: "Create your account",
  description: "Register for eGhai Books and set up your business accounts and GST in a few guided steps.",
};

export default function RegisterPage() {
  return (
    <div className="w-full max-w-5xl">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-semibold text-ink sm:text-3xl">Create your eGhai Books account</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
          Set up your business in a few guided steps. Your progress is saved, so you can leave and continue later.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <RegisterWizard />
      </Suspense>
    </div>
  );
}

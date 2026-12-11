"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";
import { showApiError } from "./form-errors";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").refine((v) => EMAIL_RE.test(v), "Enter a valid email address, like name@company.com."),
});
type Values = z.infer<typeof schema>;

export function ForgotPasswordForm() {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "" } });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = form;
  const [sent, setSent] = useState<{ email: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await post<{ message: string }>("/auth/forgot-password", { email: v.email.trim() });
      // Always the same generic message, whether or not an account exists (no account enumeration).
      setSent({ email: v.email.trim(), message: r.message });
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const rest = showApiError(e, form, ["email"]);
        if (rest) setError(rest);
        return;
      }
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    }
  });

  if (sent) {
    return (
      <div className="space-y-4" aria-live="polite">
        <Alert tone="success" title="Check your email">
          {sent.message} The link is valid for a limited time. If you do not see the email, check your spam folder.
        </Alert>
        <p className="text-sm text-muted">
          Requested for <strong className="text-ink">{sent.email}</strong>. Wrong address?{" "}
          <button type="button" onClick={() => setSent(null)} className="font-medium text-brand-700 hover:underline">Try again</button>
        </p>
        <Link href="/login" className="inline-block text-sm font-medium text-brand-700 hover:underline">Back to sign in</Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <Input
        label="Email address" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
        placeholder="name@company.com" required error={errors.email?.message} disabled={isSubmitting}
        hint="We will email a link to choose a new password." {...register("email")}
      />
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>{isSubmitting ? "Sending…" : "Send reset link"}</Button>
      <p className="text-center text-sm text-muted">
        Remembered it? <Link href="/login" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>
      </p>
    </form>
  );
}

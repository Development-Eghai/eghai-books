"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { errorMessage, post } from "@/lib/api";
import { AuthShell } from "@/components/admin/auth-shell";

const schema = z.object({ email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address.") });

export default function AdminForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: "" } });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const res = await post<{ message: string }>("/admin/auth/forgot-password", { email: v.email.trim() }, { admin: true });
      setSent(res?.message ?? "If this address belongs to an admin account, a reset link has been sent.");
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your staff email address and we will send a link to choose a new password."
      footer={<Link href="/admin/login" className="underline-offset-2 hover:text-white hover:underline">Back to sign in</Link>}
    >
      {sent ? (
        <Alert tone="success" title="Check your inbox">
          {sent} The link works once and expires soon. If nothing arrives, check spam or ask a Super Admin.
        </Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Input label="Email" type="email" autoComplete="username" inputMode="email" autoFocus required error={errors.email?.message} {...register("email")} />
          <Button type="submit" className="w-full" loading={isSubmitting}>Send reset link</Button>
        </form>
      )}
    </AuthShell>
  );
}

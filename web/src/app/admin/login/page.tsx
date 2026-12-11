"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ApiError, errorMessage, post } from "@/lib/api";
import { clearApiCache } from "@/lib/session";
import type { AdminInfo } from "@/lib/types";
import { AuthShell } from "@/components/admin/auth-shell";
import { safeAdminNext } from "@/components/admin/helpers";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address, e.g. name@eghai.in."),
  password: z.string().min(1, "Enter your password."),
  totp_code: z.string().trim().optional(),
});
type Values = z.infer<typeof schema>;

function LoginForm() {
  const router = useRouter();
  const next = safeAdminNext(useSearchParams().get("next"));
  const [needTotp, setNeedTotp] = useState(false);
  const [formError, setFormError] = useState<{ title?: string; message: string } | null>(null);
  const {
    register, handleSubmit, setError, setFocus, formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", totp_code: "" } });

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    if (needTotp && !(v.totp_code ?? "").trim()) {
      setError("totp_code", { message: "Enter the 6-digit code from your authenticator app." });
      return;
    }
    try {
      const res = await post<{ admin: AdminInfo }>("/admin/auth/login", {
        email: v.email.trim(), password: v.password, totp_code: needTotp ? (v.totp_code ?? "").replace(/\s+/g, "") : undefined,
      }, { admin: true });
      await clearApiCache();
      router.replace(res.admin.requires_2fa_enrolment ? "/admin/setup-2fa" : next);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "totp_required") {
          setNeedTotp(true);
          setTimeout(() => setFocus("totp_code"), 0);
          return;
        }
        if (e.code === "invalid_totp") {
          setError("totp_code", { message: e.message });
          return;
        }
        if (e.code === "account_locked" || e.status === 429) {
          setFormError({ title: "Sign-in temporarily locked", message: e.message });
          return;
        }
        if (e.code === "invalid_credentials") {
          setFormError({ message: "Incorrect email or password." });
          return;
        }
      }
      setFormError({ message: errorMessage(e) });
    }
  });

  return (
    <AuthShell
      title="Sign in"
      subtitle="Use your eGhai staff account. New here? Use the set-password link in your invitation email."
      footer={<Link href="/admin/forgot-password" className="underline-offset-2 hover:text-white hover:underline">Forgot your password?</Link>}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="danger" title={formError.title}>{formError.message}</Alert>}
        <Input label="Email" type="email" autoComplete="username" inputMode="email" autoFocus required error={errors.email?.message} {...register("email")} />
        <Input label="Password" type="password" autoComplete="current-password" required error={errors.password?.message} {...register("password")} />
        {needTotp && (
          <Input
            label="Authenticator code" autoComplete="one-time-code" inputMode="numeric" maxLength={12} placeholder="123456" required
            hint="Open your authenticator app and enter the current 6-digit code."
            error={errors.totp_code?.message} {...register("totp_code")}
          />
        )}
        <Button type="submit" className="w-full" loading={isSubmitting}>{needTotp ? "Verify and sign in" : "Sign in"}</Button>
      </form>
    </AuthShell>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#161c22] pt-24"><PageSpinner label="Loading…" /></div>}>
      <LoginForm />
    </Suspense>
  );
}

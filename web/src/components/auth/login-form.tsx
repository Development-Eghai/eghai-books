"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/form";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";
import { clearApiCache, useMe } from "@/lib/session";
import type { Me } from "@/lib/types";
import { showApiError } from "./form-errors";
import { PasswordField } from "./password";
import { isInviteTarget, postAuthDestination, registerLinkWithNext, safeNext } from "./safe-next";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").refine((v) => EMAIL_RE.test(v), "Enter a valid email address, like name@company.com."),
  password: z.string().min(1, "Enter your password."),
  remember: z.boolean(),
  totp_code: z.string(),
});
type Values = z.infer<typeof schema>;

interface Notice {
  tone: "danger" | "warning";
  message: string;
  showReset?: boolean;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { me, isLoading } = useMe();
  const [redirecting, setRedirecting] = useState(false);
  const [needTotp, setNeedTotp] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "", remember: false, totp_code: "" },
  });
  const { register, handleSubmit, setError, setFocus, formState: { errors, isSubmitting } } = form;

  // Already signed in: do not show the form, continue where the user belongs.
  useEffect(() => {
    if (me) router.replace(postAuthDestination(!!me.workspace, next));
  }, [me, next, router]);

  useEffect(() => {
    if (needTotp) setFocus("totp_code");
  }, [needTotp, setFocus]);

  const onSubmit = handleSubmit(async (v) => {
    setNotice(null);
    if (needTotp && v.totp_code.replace(/\s+/g, "").length < 6) {
      setError("totp_code", { type: "validate", message: "Enter the 6-digit code from your authenticator app." }, { shouldFocus: true });
      return;
    }
    try {
      const r = await post<Me>("/auth/login", {
        email: v.email.trim(),
        password: v.password,
        remember: v.remember,
        totp_code: needTotp ? v.totp_code.replace(/\s+/g, "") : undefined,
      });
      setRedirecting(true);
      await clearApiCache();
      router.replace(postAuthDestination(!!r.workspace, next));
    } catch (e) {
      setRedirecting(false);
      if (e instanceof ApiError) {
        if (e.code === "totp_required") {
          setNeedTotp(true);
          return;
        }
        if (e.code === "invalid_totp") {
          setError("totp_code", { type: "server", message: e.message }, { shouldFocus: true });
          return;
        }
        if (e.code === "invalid_credentials") {
          setNotice({ tone: "danger", message: "Incorrect email or password. Check both and try again.", showReset: true });
          setFocus("password");
          return;
        }
        if (e.status === 429 || e.code === "account_locked") {
          setNotice({ tone: "warning", message: e.message, showReset: e.code === "account_locked" });
          return;
        }
        if (e.status === 422) {
          const rest = showApiError(e, form, ["email", "password", "totp_code"]);
          if (rest) setNotice({ tone: "danger", message: rest });
          return;
        }
        setNotice({ tone: "danger", message: e.message });
        return;
      }
      setNotice({ tone: "danger", message: "Something went wrong. Please try again." });
    }
  });

  if (me || redirecting) return <PageSpinner label="Signing you in…" />;
  if (isLoading) return <PageSpinner label="Checking your session…" />;

  const busy = isSubmitting;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-describedby={notice ? "login-notice" : undefined}>
      {isInviteTarget(next) && (
        <Alert tone="info" title="You were invited to join a business">
          Sign in with the email address the invitation was sent to. If you are new to eGhai Books, <Link className="font-medium text-brand-700 underline" href={registerLinkWithNext(next!)}>create an account</Link> first.
        </Alert>
      )}
      {notice && (
        <div id="login-notice">
          <Alert tone={notice.tone}>
            <p>{notice.message}</p>
            {notice.showReset && (
              <p className="mt-1"><Link href="/forgot-password" className="font-medium text-brand-700 underline">Forgot your password? Reset it</Link></p>
            )}
          </Alert>
        </div>
      )}
      <Input
        label="Email address" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
        placeholder="name@company.com" required error={errors.email?.message} disabled={busy} {...register("email")}
      />
      <PasswordField
        label="Password" autoComplete="current-password" required error={errors.password?.message} disabled={busy} {...register("password")}
      />
      {needTotp && (
        <Input
          label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="123456" required
          hint="Open your authenticator app and enter the 6-digit code for eGhai Books."
          error={errors.totp_code?.message} disabled={busy} className="num" {...register("totp_code")}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Checkbox label="Keep me signed in on this device" disabled={busy} {...register("remember")} />
        <Link href="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">Forgot password?</Link>
      </div>
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {busy ? "Signing in…" : needTotp ? "Verify and sign in" : "Sign in"}
      </Button>
      <p className="text-center text-sm text-muted">
        New to eGhai Books?{" "}
        <Link href={isInviteTarget(next) ? registerLinkWithNext(next!) : "/register"} className="font-medium text-brand-700 hover:underline">Create an account</Link>
      </p>
    </form>
  );
}

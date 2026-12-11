"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { secondsFromMessage } from "../form-errors";
import { SaveForLater, StepHeading } from "./common";
import type { Wizard } from "./use-onboarding";

const DEFAULT_COOLDOWN = 60;

export function StepVerify({ wiz }: { wiz: Wizard }) {
  const toast = useToast();
  const email = wiz.user?.email ?? "";
  const inputRef = useRef<HTMLInputElement>(null);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needSignIn, setNeedSignIn] = useState(false);
  // The code was emailed the moment the account was created, so the 60-second wait starts now in that case.
  const [cooldownUntil, setCooldownUntil] = useState(() => (wiz.registeredHere ? Date.now() + DEFAULT_COOLDOWN * 1000 : 0));
  const [now, setNow] = useState(() => Date.now());
  const remaining = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Someone who opened the emailed link in another tab: re-check when this tab regains focus.
  const { refresh } = wiz;
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    if (!busy) inputRef.current?.focus();
  }, [busy]);

  async function submit(code: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await post("/auth/verify-email", { otp: code });
      toast.success("Email verified.");
      await wiz.refresh();
    } catch (e) {
      setOtp("");
      if (e instanceof ApiError) {
        if (e.status === 401) {
          setError("Your session has ended. Please sign in again to enter your code.");
          setNeedSignIn(true);
        } else {
          setError(e.fields.otp ?? e.message);
        }
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  function onChange(e: ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setOtp(digits);
    if (error) setError(null);
    if (digits.length === 6) void submit(digits);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (otp.length === 6) void submit(otp);
    else setError("Enter the 6-digit code from your email.");
  }

  async function resend() {
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const r = await post<{ sent: boolean; cooldown_seconds?: number }>("/auth/resend-verification");
      setCooldownUntil(Date.now() + (r.cooldown_seconds ?? DEFAULT_COOLDOWN) * 1000);
      setNow(Date.now());
      setOtp("");
      setNotice("A new code has been sent. Older codes no longer work.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setCooldownUntil(Date.now() + secondsFromMessage(e.message, DEFAULT_COOLDOWN) * 1000);
        setNow(Date.now());
        setError(e.message);
      } else if (e instanceof ApiError && e.code === "already_verified") {
        void wiz.refresh();
      } else {
        setError(e instanceof ApiError ? e.message : "We could not send a new code. Please try again.");
      }
    } finally {
      setResending(false);
    }
  }

  return (
    <div>
      <StepHeading
        title="Verify your email" focus={false}
        description={<>We emailed a 6-digit code and a confirmation link to <strong className="text-ink">{email}</strong>. Enter the code here, or open the link in the email.</>}
      />
      <form onSubmit={onSubmit} noValidate className="max-w-sm">
        <Field id="otp" label="Verification code" required error={error ?? undefined} hint="Check your spam folder if it does not arrive within a minute.">
          <input
            ref={inputRef} id="otp" value={otp} onChange={onChange} disabled={busy}
            inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="••••••" autoFocus
            aria-invalid={error ? true : undefined} aria-describedby={error ? "otp-err" : "otp-hint"}
            className={clsx(
              "num block h-14 w-full rounded-md border bg-white px-3 text-center text-2xl font-semibold tracking-[0.5em] text-ink placeholder:text-line focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-canvas",
              error ? "border-danger-600" : "border-line",
            )}
          />
        </Field>
        <div aria-live="polite" className="mt-3 min-h-5 text-sm">
          {busy && <span className="text-muted">Checking your code…</span>}
          {notice && !busy && <span className="font-medium text-brand-700">{notice}</span>}
        </div>
        <Button type="submit" size="lg" className="mt-3 w-full" loading={busy} disabled={otp.length < 6}>Verify email</Button>
      </form>

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-5 text-sm">
        <Button variant="secondary" size="sm" onClick={resend} loading={resending} disabled={remaining > 0 || busy}>
          {remaining > 0 ? `Resend code in ${remaining}s` : "Resend code"}
        </Button>
        <SaveForLater />
        <Link href="/contact" className="text-muted hover:text-ink hover:underline">Need help?</Link>
      </div>
      {needSignIn && (
        <Alert tone="warning" className="mt-4">
          <Link href="/login" className="font-medium text-brand-700 underline">Sign in</Link> and you will return to this step.
        </Alert>
      )}
    </div>
  );
}

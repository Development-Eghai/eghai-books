"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { ApiError, post } from "@/lib/api";
import { useMe } from "@/lib/session";

type State =
  | { kind: "verifying" }
  | { kind: "verified"; email: string | null }
  | { kind: "invalid"; message: string }
  | { kind: "error"; message: string };

/** Handles the link in the verification email: /verify-email?token=… */
export function VerifyEmailView() {
  const token = useSearchParams().get("token")?.trim() ?? "";
  const { me, mutate } = useMe();
  const [state, setState] = useState<State>(token ? { kind: "verifying" } : { kind: "invalid", message: "This verification link is incomplete." });
  // A token is single-use: React StrictMode runs effects twice in development, so guard the request.
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    post<{ verified: boolean; email: string }>("/auth/verify-email", { token })
      .then((r) => {
        setState({ kind: "verified", email: r.email });
        void mutate(); // refresh the signed-in user (if any) so the wizard moves to the next step
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.code === "invalid_token" || e.status === 422)) setState({ kind: "invalid", message: e.message });
        else setState({ kind: "error", message: e instanceof ApiError ? e.message : "Something went wrong. Please try again." });
      });
  }, [token, mutate]);

  if (state.kind === "verifying") return <PageSpinner label="Verifying your email…" />;

  if (state.kind === "verified") {
    const signedIn = !!me;
    return (
      <div className="space-y-4" aria-live="polite">
        <Alert tone="success" title="Email verified">
          {state.email ? <>Thank you. <strong className="text-ink">{state.email}</strong> is now confirmed.</> : "Thank you. Your email address is now confirmed."}
        </Alert>
        {signedIn ? (
          <ButtonLink href={me?.workspace ? "/app" : "/register"} size="lg" className="w-full">
            {me?.workspace ? "Go to your dashboard" : "Continue setting up your business"}
          </ButtonLink>
        ) : (
          <ButtonLink href="/login" size="lg" className="w-full">Sign in to continue</ButtonLink>
        )}
      </div>
    );
  }

  if (state.kind === "invalid") {
    return (
      <div className="space-y-4">
        <Alert tone="warning" title="This link cannot be used">
          {state.message} Sign in, and you can request a new code from the registration page.
        </Alert>
        <ButtonLink href={me ? "/register" : "/login"} size="lg" className="w-full">{me ? "Request a new code" : "Sign in"}</ButtonLink>
        <p className="text-center text-sm text-muted">
          Not registered yet? <Link href="/register" className="font-medium text-brand-700 hover:underline">Create an account</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Alert tone="danger" title="We could not verify your email">{state.message}</Alert>
      <ButtonLink href="/login" variant="secondary" size="lg" className="w-full">Go to sign in</ButtonLink>
    </div>
  );
}

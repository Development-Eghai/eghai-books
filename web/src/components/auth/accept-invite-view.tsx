"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { clearApiCache, useMe } from "@/lib/session";
import { inviteLink, loginLinkWithNext, registerLinkWithNext } from "./safe-next";

interface Problem {
  code: string;
  message: string;
}

/** /accept-invite?token=… — explains the invitation, then joins the business when the user confirms. */
export function AcceptInviteView() {
  const token = useSearchParams().get("token")?.trim() ?? "";
  const router = useRouter();
  const toast = useToast();
  const { me, isLoading, error, mutate } = useMe();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [leaving, setLeaving] = useState(false);

  if (!token) {
    return (
      <div className="space-y-4">
        <Alert tone="warning" title="This invitation link is incomplete">
          Open the link from your invitation email again, or ask the person who invited you to send a new one.
        </Alert>
        <ButtonLink href="/login" variant="secondary" size="lg" className="w-full">Go to sign in</ButtonLink>
      </div>
    );
  }
  if (isLoading || leaving) return <PageSpinner label={leaving ? "Opening the business…" : "Checking your session…"} />;

  const here = inviteLink(token);

  async function accept() {
    setBusy(true);
    setProblem(null);
    try {
      await post("/app/invitations/accept", { token });
      setLeaving(true);
      await clearApiCache();
      toast.success("You have joined the business.");
      router.replace("/app");
    } catch (e) {
      setLeaving(false);
      if (e instanceof ApiError) {
        if (e.status === 401) void mutate();
        setProblem({ code: e.code, message: e.message });
      } else {
        setProblem({ code: "unknown", message: "Something went wrong. Please try again." });
      }
    } finally {
      setBusy(false);
    }
  }

  async function useAnotherAccount() {
    setBusy(true);
    try {
      await post("/auth/logout");
    } catch {
      /* already signed out */
    }
    await clearApiCache();
    window.location.href = loginLinkWithNext(here);
  }

  if (!me || error) {
    return (
      <div className="space-y-5">
        <p className="text-sm text-ink-soft">
          You have been invited to join a business on eGhai Books. Sign in with the email address the invitation was sent to, or create a free account with that address first.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <ButtonLink href={loginLinkWithNext(here)} size="lg">Sign in</ButtonLink>
          <ButtonLink href={registerLinkWithNext(here)} variant="secondary" size="lg">Create account</ButtonLink>
        </div>
        <p className="text-xs text-muted">The invitation stays valid while you do this; you will return to this page afterwards.</p>
      </div>
    );
  }

  if (!me.user.email_verified) {
    return (
      <div className="space-y-4">
        <Alert tone="info" title="Verify your email first">
          You are signed in as <strong>{me.user.email}</strong>. Confirm this email address, then come back to accept the invitation.
        </Alert>
        <ButtonLink href={registerLinkWithNext(here)} size="lg" className="w-full">Verify my email</ButtonLink>
      </div>
    );
  }

  const mismatch = problem?.code === "invitation_email_mismatch";
  const dead = problem?.code === "invalid_token";
  return (
    <div className="space-y-5">
      {!mismatch && (
        <p className="text-sm text-ink-soft">
          You are signed in as <strong className="text-ink">{me.user.email}</strong>. Accepting adds you to the business that invited you, with the access they chose for you.
        </p>
      )}
      {problem && (
        <div aria-live="assertive">
          {mismatch ? (
            <Alert tone="warning" title="This invitation was sent to a different email address">
              You are signed in as <strong>{me.user.email}</strong>, but the invitation is for another address. Sign in with the address the invitation was sent to.
            </Alert>
          ) : dead ? (
            <Alert tone="danger" title="This invitation can no longer be used">
              {problem.message} Ask the person who invited you to send a new invitation.
            </Alert>
          ) : (
            <Alert tone="danger">{problem.message}</Alert>
          )}
        </div>
      )}
      {mismatch ? (
        <Button size="lg" className="w-full" loading={busy} onClick={useAnotherAccount}>Sign out and use another account</Button>
      ) : dead ? (
        <ButtonLink href={me.workspace ? "/app" : "/register"} variant="secondary" size="lg" className="w-full">{me.workspace ? "Go to your dashboard" : "Continue"}</ButtonLink>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Button size="lg" loading={busy} onClick={accept}>{busy ? "Joining…" : "Accept invitation"}</Button>
          <Button size="lg" variant="secondary" disabled={busy} onClick={useAnotherAccount}>Use a different account</Button>
        </div>
      )}
    </div>
  );
}

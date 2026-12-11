"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ApiError } from "@/lib/api";
import { Alert } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useMe } from "@/lib/session";

/** Codes that mean "the licence/account state blocks this", not "your input was wrong". */
const LICENCE_CODES = new Set([
  "license_expired", "account_suspended", "account_terminated", "account_rejected", "tenant_suspended",
  "pending_approval", "pending_payment", "setup_incomplete", "not_started", "none",
]);

export interface FriendlyError {
  title: string;
  message: string;
  tone: "danger" | "warning" | "info";
  code?: string;
  licence: boolean;
}

/** Turn any thrown value into a calm, specific message. Raw exception text is never shown (ApiError.message is server-sanitised). */
export function friendlyError(e: unknown): FriendlyError {
  if (!(e instanceof ApiError)) {
    return { title: "Something went wrong", message: "Something went wrong. Please try again.", tone: "danger", licence: false };
  }
  const code = e.code;
  switch (code) {
    case "license_expired":
      return { title: "Subscription expired", licence: true, tone: "warning", code,
        message: "Your subscription has expired. You can view and export your data; new entries are blocked until you renew." };
    case "account_suspended":
    case "tenant_suspended":
      return { title: "Account suspended", licence: true, tone: "danger", code,
        message: "This account is suspended, so changes are blocked. Please contact eGhai support to restore access." };
    case "account_terminated":
      return { title: "Account closed", licence: true, tone: "danger", code, message: "This account has been closed." };
    case "account_rejected":
      return { title: "Registration not approved", licence: true, tone: "danger", code, message: "This registration was not approved. Please contact eGhai support." };
    case "pending_approval":
      return { title: "Awaiting approval", licence: true, tone: "info", code, message: "Your account is waiting for approval from the eGhai team. Most features unlock once it is approved." };
    case "pending_payment":
      return { title: "Payment required", licence: true, tone: "warning", code, message: "Payment is required to activate this subscription. Please contact eGhai." };
    case "feature_not_entitled":
      return { title: "Not in your plan", licence: false, tone: "info", code, message: "This feature is not included in your current plan." };
    case "permission_denied":
    case "forbidden":
      return { title: "No permission", licence: false, tone: "warning", code, message: "You don't have permission to do this. Ask the business owner to update your role." };
    case "csrf_failed":
      return { title: "Session security check failed", licence: false, tone: "warning", code, message: "Your session security token expired. Refresh the page and try again." };
    default:
      return { title: e.status >= 500 ? "Server problem" : "Couldn't complete that", message: e.message, tone: "danger", code, licence: LICENCE_CODES.has(code) };
  }
}

/** Reports a failed action as a toast. Licence problems also refresh the workspace so the banner updates. */
export function useReportError() {
  const toast = useToast();
  const { mutate } = useMe();
  return useCallback((e: unknown) => {
    const f = friendlyError(e);
    toast.error(f.message);
    if (f.licence) void mutate();
    if (e instanceof ApiError && e.status === 401) window.location.href = "/login?next=" + encodeURIComponent(window.location.pathname);
  }, [toast, mutate]);
}

/** Inline error panel for a failed fetch, with retry. Licence blocks get an explanatory message and a link. */
export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry?: () => void; title?: string }) {
  const f = friendlyError(error);
  return (
    <Alert
      tone={f.tone}
      title={title ?? f.title}
      actions={
        f.licence ? (
          <Link href="/app/settings/subscription" className="text-sm font-medium text-brand-700 underline underline-offset-2">View subscription</Link>
        ) : onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
        ) : undefined
      }
    >
      {f.message}
    </Alert>
  );
}

/** Apply server 422 `fields` to a form. Returns the messages for keys that are not form fields. */
export function applyFieldErrors<K extends string>(
  e: unknown, known: readonly K[], setError: (name: K, error: { message: string }) => void,
): string[] {
  if (!(e instanceof ApiError)) return [];
  const rest: string[] = [];
  for (const [k, msg] of Object.entries(e.fields)) {
    if ((known as readonly string[]).includes(k)) setError(k as K, { message: msg });
    else rest.push(msg);
  }
  return rest;
}

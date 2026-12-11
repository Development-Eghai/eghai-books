"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, put } from "@/lib/api";
import { useMe } from "@/lib/session";
import type { Me, OnboardingState } from "@/lib/types";
import { SAVED_STEPS, stepIndex, type SavedStepKey, type WizardStepKey } from "./types";

/** Messages the server attached to a step (e.g. after `onboarding_invalid`), shown when the user lands on that step. */
export interface StepIssues {
  step: WizardStepKey;
  fields: Record<string, string>;
  message?: string;
}

const NEXT: Record<SavedStepKey, WizardStepKey> = { business: "gst", gst: "preferences", preferences: "plan", plan: "review" };
const PREV: Partial<Record<WizardStepKey, WizardStepKey>> = { gst: "business", preferences: "gst", plan: "preferences", review: "plan" };

/** Server-driven position: not signed in -> account, unverified -> verify, else the first unsaved step. */
function serverStepOf(me: Me | undefined): WizardStepKey {
  if (!me) return "account";
  if (!me.user.email_verified) return "verify";
  return me.onboarding?.current_step ?? "business";
}

/** The account and verify steps are one-way; every later step up to the furthest saved one can be revisited. */
function canVisit(view: WizardStepKey, server: WizardStepKey): boolean {
  if (view === server) return true;
  return stepIndex(view) >= 2 && stepIndex(view) <= stepIndex(server);
}

/** Heuristic for server messages that name no field (model-level errors arrive under the key `_`). */
export function stepForIssues(fields: Record<string, string>): WizardStepKey {
  const keys = Object.keys(fields);
  const text = Object.values(fields).join(" ");
  const named = SAVED_STEPS.find((s) => keys.includes(s)); // `onboarding_incomplete` names the unfinished steps
  if (named) return named;
  for (const k of keys) {
    if (k === "registered" || k.startsWith("registrations")) return "gst";
    if (k === "plan_id" || k === "billing_interval") return "plan";
    if (["maintains_inventory", "sells", "uses_barcode", "serial_tracking", "multi_branch", "batch_expiry", "cost_centres", "purchase_management", "payroll_separately"].includes(k)) return "preferences";
  }
  if (keys.every((k) => k === "_")) {
    if (/gstin|gst |registration|effective date|filing/i.test(text)) return "gst";
    if (/plan/i.test(text)) return "plan";
  }
  return "business";
}

export function useOnboarding(afterVerify: string | null) {
  const router = useRouter();
  const { me, error, isLoading, mutate } = useMe();
  const [view, setView] = useState<WizardStepKey | null>(null);
  const [fromReview, setFromReview] = useState(false);
  const [issues, setIssues] = useState<StepIssues | null>(null);
  const [registeredHere, setRegisteredHere] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [navigated, setNavigated] = useState(false);

  const serverStep = serverStepOf(me);
  const step: WizardStepKey = view && canVisit(view, serverStep) ? view : serverStep;

  // Move the keyboard focus to the new step's heading, but never steal it on first load.
  const lastStep = useRef<WizardStepKey | null>(null);
  useEffect(() => {
    if (lastStep.current && lastStep.current !== step) setNavigated(true);
    lastStep.current = step;
  }, [step]);

  const goToApp = !!me?.workspace;
  const goToNext = !!me && me.user.email_verified && !me.workspace && !!afterVerify;
  useEffect(() => {
    if (goToApp) router.replace("/app");
    else if (goToNext && afterVerify) router.replace(afterVerify);
  }, [goToApp, goToNext, afterVerify, router]);

  const unauthenticated = error?.status === 401;
  const status: "loading" | "error" | "redirecting" | "ready" =
    redirecting || goToApp || goToNext ? "redirecting"
      : !me && isLoading ? "loading"
        : !me && error && !unauthenticated ? "error"
          : "ready";

  const go = useCallback((to: WizardStepKey) => {
    setFromReview(false);
    setView(to);
    setNavigated(true);
  }, []);

  /** Jump back from the review screen; saving then returns to review instead of walking the steps again. */
  const edit = useCallback((to: WizardStepKey) => {
    setFromReview(true);
    setView(to);
    setNavigated(true);
  }, []);

  const back = useCallback(() => {
    setView(fromReview ? "review" : (PREV[step] ?? null));
    setFromReview(false);
    setNavigated(true);
  }, [fromReview, step]);

  const save = useCallback(async (key: SavedStepKey, payload: unknown) => {
    try {
      const state = await put<OnboardingState>(`/onboarding/steps/${key}`, payload);
      await mutate((prev) => (prev ? { ...prev, onboarding: state } : prev), { revalidate: false });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSessionEnded(true);
        void mutate();
      }
      throw e;
    }
    setIssues(null);
    setView(fromReview ? "review" : NEXT[key]);
    setFromReview(false);
    setNavigated(true);
  }, [mutate, fromReview]);

  /** After POST /auth/register: the response is the same shape as GET /auth/me. */
  const registered = useCallback(async (next: Me) => {
    setRegisteredHere(true);
    setSessionEnded(false);
    setView(null);
    await mutate(next, { revalidate: false });
  }, [mutate]);

  const refresh = useCallback(() => mutate(), [mutate]);

  /** Send the user to the step a server error belongs to and keep its messages for that step's inputs. */
  const routeToIssues = useCallback((found: StepIssues) => {
    setIssues(found);
    setFromReview(true);
    setView(found.step);
    setNavigated(true);
  }, []);

  return {
    status, error, me, onboarding: me?.onboarding ?? null, user: me?.user ?? null,
    serverStep, step, fromReview, issues, registeredHere, sessionEnded, navigated,
    go, edit, back, save, registered, refresh, routeToIssues, setIssues,
    beginRedirect: () => setRedirecting(true),
  };
}

export type Wizard = ReturnType<typeof useOnboarding>;

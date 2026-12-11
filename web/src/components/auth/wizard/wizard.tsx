"use client";

import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Alert, PageSpinner, Skeleton } from "@/components/ui/layout";
import { isInviteTarget, safeNext } from "../safe-next";
import { MobileProgress, StepRail } from "./progress";
import { StepAccount } from "./step-account";
import { StepBusiness } from "./step-business";
import { StepGst } from "./step-gst";
import { StepPlan } from "./step-plan";
import { StepPreferences } from "./step-preferences";
import { StepReview } from "./step-review";
import { StepVerify } from "./step-verify";
import { useOnboarding, type Wizard } from "./use-onboarding";

function StepBody({ wiz, next }: { wiz: Wizard; next: string | null }) {
  switch (wiz.step) {
    case "account": return <StepAccount wiz={wiz} next={next} />;
    case "verify": return <StepVerify wiz={wiz} />;
    case "business": return <StepBusiness wiz={wiz} />;
    case "gst": return <StepGst wiz={wiz} />;
    case "preferences": return <StepPreferences wiz={wiz} />;
    case "plan": return <StepPlan wiz={wiz} />;
    case "review": return <StepReview wiz={wiz} />;
  }
}

/** The resumable registration wizard. The server decides where the user is; the browser only renders it. */
export function RegisterWizard() {
  // An invitation link can send a new user here first; after the email is verified they continue to the invitation
  // instead of creating a business of their own.
  const next = safeNext(useSearchParams().get("next"));
  const invite = isInviteTarget(next) ? next : null;
  const wiz = useOnboarding(invite);

  if (wiz.status === "loading") {
    return (
      <div className="rounded-[var(--radius-card)] border border-line bg-white p-8 shadow-[var(--shadow-card)]" aria-busy="true">
        <Skeleton className="mb-4 h-7 w-56" />
        <Skeleton className="mb-3 h-10 w-full" />
        <Skeleton className="mb-3 h-10 w-full" />
        <Skeleton className="h-10 w-2/3" />
      </div>
    );
  }
  if (wiz.status === "error") {
    return (
      <Alert tone="danger" title="We could not load your registration" actions={<Button size="sm" variant="secondary" onClick={() => void wiz.refresh()}>Try again</Button>}>
        {wiz.error?.message ?? "Check your connection and try again."}
      </Alert>
    );
  }
  if (wiz.status === "redirecting") {
    return <PageSpinner label={invite && !wiz.me?.workspace ? "Taking you to your invitation…" : "Opening your workspace…"} />;
  }

  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)] md:grid md:grid-cols-[17rem_1fr]">
      <aside className="hidden border-r border-line bg-canvas p-5 md:block">
        <StepRail current={wiz.step} reached={wiz.serverStep} onGo={wiz.go} />
      </aside>
      <div className="min-w-0 p-5 sm:p-8">
        <MobileProgress current={wiz.step} />
        <StepBody key={wiz.step} wiz={wiz} next={invite} />
      </div>
    </div>
  );
}

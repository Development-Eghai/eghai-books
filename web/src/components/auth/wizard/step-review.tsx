"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, useApi } from "@/lib/api";
import { clearApiCache } from "@/lib/session";
import type { PublicPlan } from "@/lib/types";
import { SaveForLater, StepAlert, StepHeading, useReference } from "./common";
import { BusinessSummary, GstSummary, PlanSummary, PreferencesSummary, SummarySection } from "./review-summary";
import { stepForIssues, type Wizard } from "./use-onboarding";

type Failure = { kind: "provisioning" | "other"; message: string };

export function StepReview({ wiz }: { wiz: Wizard }) {
  const router = useRouter();
  const toast = useToast();
  const { reference } = useReference();
  const plans = useApi<{ plans: PublicPlan[] }>("/public/plans");
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const steps = wiz.onboarding?.steps;
  const previousFailed = wiz.onboarding?.status === "failed" && !failure;

  async function create() {
    if (creating) return;
    setCreating(true);
    setFailure(null);
    try {
      await post("/onboarding/complete");
      wiz.beginRedirect(); // keep the wizard from flashing back to step 1 while the cache is cleared
      await clearApiCache();
      toast.success("Your workspace is ready.");
      router.replace("/app");
    } catch (e) {
      setCreating(false);
      if (!(e instanceof ApiError)) {
        setFailure({ kind: "other", message: "Something went wrong. Please try again." });
        return;
      }
      if (e.code === "provisioning_failed") {
        setFailure({ kind: "provisioning", message: e.message });
      } else if (e.code === "onboarding_incomplete" || e.code === "onboarding_invalid") {
        // Take the user to the first step that has a problem and show what the server said.
        wiz.routeToIssues({ step: stepForIssues(e.fields), fields: e.fields, message: Object.keys(e.fields).length ? undefined : e.message });
      } else if (e.code === "email_not_verified" || e.status === 401) {
        void wiz.refresh();
        setFailure({ kind: "other", message: e.message });
      } else {
        setFailure({ kind: "other", message: e.message });
      }
    }
  }

  return (
    <div>
      <StepHeading title="Review and create your workspace" focus={wiz.navigated} description="Check your details. Use Edit to change anything, then create your workspace." />

      {failure?.kind === "provisioning" && (
        <div className="mb-5" aria-live="assertive">
          <Alert
            tone="danger" title="We could not finish creating your workspace"
            actions={<Button size="sm" onClick={create} loading={creating}>Try again</Button>}
          >
            {failure.message} Nothing was half-created, and all the details below are saved.
          </Alert>
        </div>
      )}
      {failure?.kind === "other" && <StepAlert message={failure.message} />}
      {previousFailed && (
        <div className="mb-5">
          <Alert tone="warning" title="Your last attempt did not finish">
            Your details are saved. Press <strong>Create my workspace</strong> to try again.
          </Alert>
        </div>
      )}

      <div className="space-y-4">
        <SummarySection title="Account">
          <p className="text-sm text-ink">{wiz.user?.full_name} · <span className="text-ink-soft">{wiz.user?.email}</span></p>
        </SummarySection>
        <SummarySection title="Business" onEdit={() => wiz.edit("business")} editLabel="Edit business details">
          <BusinessSummary data={steps?.business} reference={reference} />
        </SummarySection>
        <SummarySection title="GST registration" onEdit={() => wiz.edit("gst")} editLabel="Edit GST registration">
          <GstSummary data={steps?.gst} reference={reference} />
        </SummarySection>
        <SummarySection title="Preferences" onEdit={() => wiz.edit("preferences")} editLabel="Edit preferences">
          <PreferencesSummary data={steps?.preferences} />
        </SummarySection>
        <SummarySection title="Plan" onEdit={() => wiz.edit("plan")} editLabel="Edit plan">
          <PlanSummary data={steps?.plan} plans={plans.data?.plans} />
        </SummarySection>
      </div>

      {creating ? (
        <div role="status" className="mt-8 rounded-lg border border-brand-200 bg-brand-50 px-5 py-5 text-sm text-brand-800">
          <p className="flex items-center gap-2 font-semibold">
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
              <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            </svg>
            Setting up your chart of accounts, voucher types and GST…
          </p>
          <p className="mt-1 text-brand-700">Please keep this page open. You will be taken to your dashboard automatically.</p>
        </div>
      ) : (
        <div className="mt-8 flex flex-col-reverse gap-3 border-t border-line-soft pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={wiz.back}>Back</Button>
            <SaveForLater />
          </div>
          <Button size="lg" onClick={create} className="sm:min-w-52">Create my workspace</Button>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { RadioGroup } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { showApiError } from "../form-errors";
import { StepAlert, StepFooter, StepHeading, useServerIssues } from "./common";
import type { Wizard } from "./use-onboarding";

/**
 * The only answer asked for is what the business sells. It is stored with the business profile and does not switch
 * anything on or off. The API's PreferencesStep still lists the other keys, so they are sent with their defaults.
 */
const schema = z.object({ sells: z.enum(["products", "services", "both"]) });
export type PreferenceValues = z.infer<typeof schema>;

const FIELDS = ["sells"] as const;

function savedSells(saved: Record<string, unknown> | null | undefined): PreferenceValues["sells"] {
  const sells = saved?.sells;
  return sells === "products" || sells === "services" || sells === "both" ? sells : "both";
}

export function StepPreferences({ wiz }: { wiz: Wizard }) {
  const saved = wiz.onboarding?.steps.preferences;
  const form = useForm<PreferenceValues>({ resolver: zodResolver(schema), defaultValues: { sells: savedSells(saved) } });
  const { handleSubmit, watch, setValue, formState: { isSubmitting } } = form;
  const [formError, setFormError] = useState<string | null>(null);
  const issueMessage = useServerIssues(wiz.issues, "preferences", form, FIELDS);
  const sells = watch("sells");
  const busy = isSubmitting;

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await wiz.save("preferences", {
        sells: v.sells,
        // Not asked for: stock is always on for products; there are no barcode, serial, batch, cost-centre, branch or payroll features.
        maintains_inventory: false,
        uses_barcode: false,
        serial_tracking: false,
        multi_branch: false,
        batch_expiry: false,
        cost_centres: false,
        purchase_management: typeof saved?.purchase_management === "boolean" ? saved.purchase_management : true,
        payroll_separately: false,
      });
    } catch (e) {
      setFormError(showApiError(e, form, FIELDS));
    }
  });

  return (
    <div>
      <StepHeading
        title="How do you work?" focus={wiz.navigated}
        description="One quick question about your business."
      />
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <StepAlert message={formError ?? issueMessage} />

        <RadioGroup<"products" | "services" | "both">
          name="sells" label="What do you sell?" value={sells} onChange={(v) => setValue("sells", v, { shouldDirty: true })}
          options={[
            { value: "products", label: "Products", hint: "Goods you buy and sell or make" },
            { value: "services", label: "Services", hint: "Work, consulting, repairs" },
            { value: "both", label: "Both", hint: "Products and services" },
          ]}
        />

        <Alert tone="info">
          Your answer is saved with your business details. It does not switch anything on or off: eGhai Books is the same for every business.
        </Alert>

        <StepFooter onBack={wiz.back} saving={busy} submitLabel={busy ? "Saving…" : "Continue"} />
      </form>
    </div>
  );
}

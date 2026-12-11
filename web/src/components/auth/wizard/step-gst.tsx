"use client";

import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { FormProvider, useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/form";
import { Alert } from "@/components/ui/layout";
import { showApiError } from "../form-errors";
import { ReferenceGate, StepAlert, StepFooter, StepHeading, useServerIssues } from "./common";
import { GstRegistrationRow } from "./gst-registration-row";
import {
  MAX_REGISTRATIONS, emptyRegistration, gstDefaults, gstPayload, gstSchema, normaliseGstin, type GstValues,
} from "./gst-schema";
import type { GstinCheckResult } from "./gstin-check";
import type { Reference } from "./types";
import type { Wizard } from "./use-onboarding";

const FIELDS = ["registered", "registrations"] as const;

export function StepGst({ wiz }: { wiz: Wizard }) {
  return (
    <div>
      <StepHeading
        title="GST registration" focus={wiz.navigated}
        description="Tell us whether your business is registered under GST. This decides which tax features are set up for you."
      />
      <ReferenceGate>{(ref) => <GstForm wiz={wiz} reference={ref} />}</ReferenceGate>
    </div>
  );
}

function GstForm({ wiz, reference }: { wiz: Wizard; reference: Reference }) {
  const form = useForm<GstValues>({ resolver: zodResolver(gstSchema), defaultValues: gstDefaults(wiz.onboarding?.steps.gst) });
  const { handleSubmit, watch, setValue, control, formState: { errors, isSubmitting } } = form;
  const { fields, append, remove, replace } = useFieldArray({ control, name: "registrations" });
  const [formError, setFormError] = useState<string | null>(null);
  const issueMessage = useServerIssues(wiz.issues, "gst", form, FIELDS);
  const checks = useRef<Record<string, GstinCheckResult | null>>({});
  const registered = watch("registered");
  const busy = isSubmitting;

  function choose(v: "yes" | "no") {
    setValue("registered", v, { shouldValidate: true });
    if (v === "yes" && fields.length === 0) append(emptyRegistration(), { shouldFocus: true });
    if (v === "no") replace([]);
  }

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    if (v.registered === "yes") {
      // The live check has already told the user; do not send a GSTIN we know is wrong.
      for (let i = 0; i < v.registrations.length; i++) {
        const res = checks.current[fields[i]?.id ?? ""];
        if (res && !res.valid && res.gstin === normaliseGstin(v.registrations[i].gstin)) {
          form.setError(`registrations.${i}.gstin`, { type: "validate", message: res.errors[0] ?? "Check this GSTIN." }, { shouldFocus: true });
          return;
        }
      }
    }
    try {
      await wiz.save("gst", gstPayload(v));
    } catch (e) {
      setFormError(showApiError(e, form, FIELDS));
    }
  });

  const arrayError = errors.registrations?.message ?? errors.registrations?.root?.message;
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <StepAlert message={formError ?? issueMessage} />

        <RadioGroup<"yes" | "no">
          name="gst-registered" label="Is your business registered under GST?" value={registered === "yes" || registered === "no" ? registered : undefined}
          onChange={choose} error={errors.registered?.message}
          options={[
            { value: "yes", label: "Yes, we have a GSTIN", hint: "Regular, composition, SEZ and other registrations" },
            { value: "no", label: "No, not registered", hint: "You can add a registration later" },
          ]}
        />

        {registered === "no" && (
          <Alert tone="info" title="That is fine">
            You can add a GST registration later in Settings, whenever you register. Your books will be set up without GST registration until then.
          </Alert>
        )}

        {registered === "yes" && (
          <div className="space-y-4">
            {fields.map((f, i) => (
              <GstRegistrationRow
                key={f.id} index={i} rowId={f.id} reference={reference} canRemove={fields.length > 1} disabled={busy}
                onRemove={() => { delete checks.current[f.id]; remove(i); }}
                onCheck={(id, r) => { checks.current[id] = r; }}
              />
            ))}
            {arrayError && <p role="alert" className="text-xs font-medium text-danger-600">{arrayError}</p>}
            <Button
              variant="secondary" onClick={() => append(emptyRegistration(), { shouldFocus: true })}
              disabled={busy || fields.length >= MAX_REGISTRATIONS} icon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              Add another registration
            </Button>
            {fields.length >= MAX_REGISTRATIONS && <p className="text-xs text-muted">You can add up to {MAX_REGISTRATIONS} registrations.</p>}
            <p className="text-xs text-muted">
              Businesses with branches in several states hold one registration per state. The first one is used as the default.
            </p>
          </div>
        )}

        <details className="rounded-md border border-line-soft bg-canvas px-4 py-3 text-sm text-ink-soft">
          <summary className="cursor-pointer font-medium text-ink">What do these GST terms mean?</summary>
          <dl className="mt-3 space-y-2.5">
            <div>
              <dt className="font-medium text-ink">GSTIN</dt>
              <dd>The 15-character GST identification number on your registration certificate. Its first two digits are the state code.</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Composition scheme</dt>
              <dd>A simplified option for small taxpayers: you pay tax at a fixed percentage of turnover and file less often, but you cannot charge GST separately on invoices or claim input tax credit.</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">QRMP (Quarterly Return, Monthly Payment)</dt>
              <dd>A scheme for eligible small taxpayers to file returns every quarter while still paying tax every month. Check eligibility with your accountant.</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Effective date</dt>
              <dd>The date from which your registration is valid, printed on the GST certificate.</dd>
            </div>
          </dl>
        </details>

        <StepFooter onBack={wiz.back} saving={busy} submitLabel={busy ? "Saving…" : "Continue"} />
      </form>
    </FormProvider>
  );
}

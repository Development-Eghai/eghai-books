"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input, Select, Textarea } from "@/components/ui/form";
import { showApiError } from "../form-errors";
import { BUSINESS_FIELDS, businessDefaults, businessPayload, businessSchema, type BusinessValues } from "./business-schema";
import { ReferenceGate, Section, StepAlert, StepFooter, StepHeading, useServerIssues } from "./common";
import type { Reference } from "./types";
import type { Wizard } from "./use-onboarding";

export function StepBusiness({ wiz }: { wiz: Wizard }) {
  return (
    <div>
      <StepHeading
        title="Tell us about your business" focus={wiz.navigated}
        description="These details appear on your invoices and set up your books. You can change most of them later in Settings."
      />
      <ReferenceGate>{(ref) => <BusinessForm wiz={wiz} reference={ref} />}</ReferenceGate>
    </div>
  );
}

function BusinessForm({ wiz, reference }: { wiz: Wizard; reference: Reference }) {
  const saved = wiz.onboarding?.steps.business ?? null;
  const [defaults] = useState(() => businessDefaults(saved, { email: wiz.user?.email ?? "", mobile: wiz.user?.mobile ?? null }));
  const form = useForm<BusinessValues>({ resolver: zodResolver(businessSchema), defaultValues: defaults });
  const { register, handleSubmit, setValue, watch, formState: { errors, isSubmitting } } = form;
  const [formError, setFormError] = useState<string | null>(null);
  const issueMessage = useServerIssues(wiz.issues, "business", form, BUSINESS_FIELDS);
  // Legal name follows the business name until the owner chooses to edit it (e.g. "Sri Murugan Traders" vs a registered name).
  const [legalLinked, setLegalLinked] = useState(!saved || defaults.legal_name === defaults.business_name);
  const businessName = watch("business_name");
  const timezones = reference.timezones.includes(defaults.timezone) ? reference.timezones : [defaults.timezone, ...reference.timezones];
  const states = useMemo(() => [...reference.states].sort((a, b) => a.name.localeCompare(b.name)), [reference.states]);

  useEffect(() => {
    if (legalLinked) setValue("legal_name", businessName, { shouldValidate: false });
  }, [legalLinked, businessName, setValue]);

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await wiz.save("business", businessPayload(v));
    } catch (e) {
      setFormError(showApiError(e, form, BUSINESS_FIELDS));
    }
  });

  const busy = isSubmitting;
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <StepAlert message={formError ?? issueMessage} />

      <Section title="Business identity">
        <Input
          label="Business name" required placeholder="e.g. Sri Murugan Traders" disabled={busy} autoComplete="organization"
          hint="The name your customers know you by." error={errors.business_name?.message} {...register("business_name")}
        />
        {legalLinked ? (
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink">Legal name</span>
            <div className="flex min-h-10 items-center justify-between gap-3 rounded-md border border-line bg-canvas px-3 py-2 text-sm">
              <span className="min-w-0 truncate text-ink-soft">{businessName || "Same as business name"}</span>
              <button type="button" onClick={() => setLegalLinked(false)} className="shrink-0 font-medium text-brand-700 hover:underline" aria-label="Edit legal name">Edit</button>
            </div>
            <p className="mt-1 text-xs text-muted">Same as the business name. Edit it if your registered name is different.</p>
          </div>
        ) : (
          <Input
            label="Legal name" required disabled={busy} hint="As on your PAN, GST certificate or incorporation documents."
            error={errors.legal_name?.message} {...register("legal_name")}
          />
        )}
        <Input
          label="Trade name (optional)" disabled={busy} hint="Only if you trade under a different name."
          error={errors.trade_name?.message} {...register("trade_name")}
        />
        <Select
          label="Constitution of business" required disabled={busy} error={errors.business_type?.message}
          hint="How your business is legally organised. Not sure? Your CA or GST certificate will say." {...register("business_type")}
        >
          <option value="">Select…</option>
          {reference.constitutions.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Select label="Industry" required disabled={busy} error={errors.industry?.message} {...register("industry")}>
          <option value="">Select…</option>
          {reference.industries.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Textarea
          label="What does your business do? (optional)" rows={2} disabled={busy} maxLength={500} className="sm:col-span-2"
          placeholder="e.g. Wholesale of electrical goods and CCTV accessories" error={errors.description?.message} {...register("description")}
        />
      </Section>

      <Section title="Business address" description="Used on invoices and to work out whether a sale is within your state.">
        <Input label="Country" value="India" readOnly disabled id="business-country" hint="eGhai Books currently supports businesses in India only." />
        <Select
          label="State / union territory" required disabled={busy} error={errors.state_code?.message}
          autoComplete="address-level1" {...register("state_code")}
        >
          <option value="">Select…</option>
          {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </Select>
        <Input label="District" required disabled={busy} placeholder="e.g. Chennai" error={errors.district?.message} {...register("district")} />
        <Input label="City / town" required disabled={busy} placeholder="e.g. Chennai" autoComplete="address-level2" error={errors.city?.message} {...register("city")} />
        <Input
          label="Address line 1" required disabled={busy} placeholder="Door no., street" autoComplete="address-line1"
          error={errors.address_line1?.message} {...register("address_line1")}
        />
        <Input label="Address line 2 (optional)" disabled={busy} placeholder="Area, landmark" autoComplete="address-line2" error={errors.address_line2?.message} {...register("address_line2")} />
        <Input
          label="PIN code" required inputMode="numeric" autoComplete="postal-code" maxLength={6} placeholder="600001" disabled={busy}
          className="num" error={errors.pin_code?.message} {...register("pin_code")}
        />
      </Section>

      <Section title="Contact and tax identity">
        <Input
          label="Business email" type="email" required inputMode="email" autoCapitalize="none" disabled={busy} autoComplete="email"
          hint="Shown on your invoices." error={errors.business_email?.message} {...register("business_email")}
        />
        <Input
          label="Business phone" type="tel" required inputMode="tel" autoComplete="tel" placeholder="98765 43210" disabled={busy}
          hint="Shown on your invoices." error={errors.business_phone?.message} {...register("business_phone")}
        />
        <Input
          label="Website (optional)" inputMode="url" autoCapitalize="none" placeholder="www.example.com" disabled={busy}
          error={errors.website?.message} {...register("website")}
        />
        <Input
          label="PAN (optional)" placeholder="ABCDE1234F" maxLength={12} autoCapitalize="characters" spellCheck={false} disabled={busy}
          className="num" hint="10 characters, for example ABCDE1234F. You can add it later." error={errors.pan?.message} {...register("pan")}
        />
      </Section>

      <Section title="Books settings" description="These decide how your accounts are kept. Defaults suit most Indian businesses.">
        <Select
          label="Financial year starts in" required disabled={busy} error={errors.fy_start_month?.message}
          hint="Indian businesses usually start the year in April." {...register("fy_start_month")}
        >
          {reference.months.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
        </Select>
        <Select label="Base currency" required disabled={busy} error={errors.base_currency?.message} hint="Your books are kept in this currency." {...register("base_currency")}>
          {reference.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Select label="Preferred language" required disabled={busy} error={errors.language?.message} {...register("language")}>
          {reference.languages.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </Select>
        <Select label="Time zone" required disabled={busy} error={errors.timezone?.message} {...register("timezone")}>
          {timezones.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
      </Section>

      <StepFooter saving={busy} submitLabel={busy ? "Saving…" : "Continue"} />
    </form>
  );
}

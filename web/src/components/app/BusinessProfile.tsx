"use client";

import { InvoicePaymentCard } from "./InvoicePaymentCard";
import { LogoCard } from "./LogoCard";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert, Card, CardHeader, PageHeader, Skeleton } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, patch, useApi } from "@/lib/api";
import { applyFieldErrors, ErrorState, friendlyError } from "./errors";
import { NoAccess, ReadOnlyNotice, useReference } from "./helpers";
import type { CompanyProfile } from "./types";
import { invalidate, useWorkspace } from "./workspace";

// Mirrors backend/app/schemas/onboarding.py::BusinessStep (the server stays authoritative).
const PHONE_RE = /^[0-9+\-() ]{7,20}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PIN_RE = /^[1-9][0-9]{5}$/;
const SITE_RE = /^(https?:\/\/)?[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/\S*)?$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const req = (label: string, min: number, max: number) =>
  z.string().trim().min(1, `Enter ${label}.`).min(min, `Needs at least ${min} characters.`).max(max, `Use at most ${max} characters.`);

const schema = z.object({
  business_name: req("the business name", 2, 200),
  legal_name: req("the legal name", 2, 250),
  trade_name: z.string().trim().max(250, "Use at most 250 characters."),
  business_type: z.string().min(1, "Choose how the business is constituted."),
  industry: z.string().min(1, "Choose an industry."),
  description: z.string().trim().max(500, "Use at most 500 characters."),
  address_line1: req("the address", 3, 200),
  address_line2: z.string().trim().max(200, "Use at most 200 characters."),
  city: req("the city or town", 2, 100),
  district: req("the district", 2, 100),
  state_code: z.string().min(1, "Choose a state or union territory."),
  pin_code: z.string().trim().regex(PIN_RE, "Enter a valid 6-digit PIN code, like 600001."),
  business_email: z.string().trim().refine((v) => v === "" || EMAIL_RE.test(v), "Enter a valid email address."),
  business_phone: z.string().trim().refine((v) => v === "" || PHONE_RE.test(v), "Enter a valid phone number."),
  website: z.string().trim().refine((v) => v === "" || SITE_RE.test(v), "Enter a valid website address, like www.example.com."),
  pan: z.string().trim().refine((v) => v === "" || PAN_RE.test(v.replace(/\s+/g, "").toUpperCase()), "A PAN has 10 characters, like ABCDE1234F."),
  language: z.string().min(1, "Choose a language."),
  timezone: z.string().min(1, "Choose a time zone."),
});
type Values = z.infer<typeof schema>;
const FIELDS = Object.keys(schema.shape) as (keyof Values)[];

const s = (v: string | null | undefined) => v ?? "";
function toValues(c: CompanyProfile): Values {
  return {
    business_name: s(c.name), legal_name: s(c.legal_name), trade_name: s(c.trade_name), business_type: s(c.business_type), industry: s(c.industry),
    description: s(c.description), address_line1: s(c.address_line1), address_line2: s(c.address_line2), city: s(c.city), district: s(c.district),
    state_code: s(c.state_code), pin_code: s(c.pin_code), business_email: s(c.business_email), business_phone: s(c.business_phone),
    website: s(c.website), pan: s(c.pan), language: s(c.language), timezone: s(c.timezone),
  };
}
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

function Skel() {
  return <div className="space-y-4" aria-busy="true" aria-label="Loading business profile"><Skeleton className="h-48" /><Skeleton className="h-64" /><Skeleton className="h-40" /></div>;
}

export function BusinessProfile() {
  const { can, canEdit, refresh } = useWorkspace();
  const toast = useToast();
  const { ref } = useReference();
  const allowed = can("company:view");
  const { data, error, isLoading, mutate } = useApi<CompanyProfile>(allowed ? "/app/company" : null);
  const editable = canEdit("company:edit");
  const [formError, setFormError] = useState<string | null>(null);

  const { register, handleSubmit, reset, setError, setFocus, formState: { errors, isSubmitting, isDirty } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: data ? toValues(data) : undefined,
  });
  useEffect(() => { if (data) reset(toValues(data)); }, [data, reset]);

  const header = <PageHeader title="Business Profile" description="The names, address and contact details used on your documents and reports." />;
  if (!allowed) return <>{header}<NoAccess what="the business profile" permission="company:view" /></>;
  if (error) return <>{header}<ErrorState error={error} onRetry={() => void mutate()} title="We couldn't load the business profile" /></>;
  if (isLoading || !data || !ref) return <>{header}<Skel /></>;

  const tzs = ref.timezones.includes(data.timezone) ? ref.timezones : [data.timezone, ...ref.timezones];
  const states = [...ref.states].sort((a, b) => a.name.localeCompare(b.name));
  const monthName = ref.months[data.fy_start_month - 1] ?? `Month ${data.fy_start_month}`;
  const err = (k: keyof Values) => errors[k]?.message;

  async function onSubmit(v: Values) {
    setFormError(null);
    try {
      const updated = await patch<CompanyProfile>("/app/company", {
        business_name: v.business_name, legal_name: v.legal_name, trade_name: orNull(v.trade_name), business_type: v.business_type,
        industry: v.industry, description: orNull(v.description), address_line1: v.address_line1, address_line2: orNull(v.address_line2),
        city: v.city, district: v.district, state_code: v.state_code, pin_code: v.pin_code, business_email: orNull(v.business_email),
        business_phone: orNull(v.business_phone), website: orNull(v.website), pan: orNull(v.pan.replace(/\s+/g, "").toUpperCase()),
        language: v.language, timezone: v.timezone,
      });
      await mutate(updated, { revalidate: false });
      reset(toValues(updated));
      toast.success("Business profile saved.");
      void refresh();
      void invalidate("/app/dashboard");
    } catch (e) {
      // server field names equal the form field names
      const fieldErrors = e instanceof ApiError ? e.fields : {};
      const rest = applyFieldErrors(e, FIELDS, (name, er) => setError(name, er));
      setFormError(rest.length ? rest.join(" ") : Object.keys(fieldErrors).length ? "Please correct the highlighted fields." : friendlyError(e).message);
      const first = FIELDS.find((k) => k in fieldErrors);
      if (first) setFocus(first);
    }
  }

  return (
    <>
      {header}
      <ReadOnlyNotice />
      {!can("company:edit") && <Alert tone="info" className="mb-4">Your role can view the business profile but not change it.</Alert>}
      <LogoCard />
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <fieldset disabled={!editable || isSubmitting} className="space-y-6">
          <legend className="sr-only">Business profile</legend>
          {formError && <Alert tone="danger">{formError}</Alert>}

          <Card>
            <CardHeader title="Business details" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Business name" required autoComplete="organization" error={err("business_name")} hint="The name shown in the app and on documents." {...register("business_name")} />
              <Input label="Legal name" required error={err("legal_name")} hint="As on your registration or PAN." {...register("legal_name")} />
              <Input label="Trade name" error={err("trade_name")} hint="Optional. If you trade under another name." {...register("trade_name")} />
              <Input label="PAN" autoComplete="off" error={err("pan")} hint="Optional. 10 characters, like ABCDE1234F." className="[&_input]:uppercase" {...register("pan")} />
              <Select label="Constitution" required error={err("business_type")} {...register("business_type")}>
                {ref.constitutions.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Select label="Industry" required error={err("industry")} {...register("industry")}>
                {ref.industries.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Textarea label="About the business" className="sm:col-span-2" error={err("description")} hint="Optional. Up to 500 characters." {...register("description")} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Address and contact" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Address line 1" required autoComplete="address-line1" className="sm:col-span-2" error={err("address_line1")} {...register("address_line1")} />
              <Input label="Address line 2" autoComplete="address-line2" className="sm:col-span-2" error={err("address_line2")} {...register("address_line2")} />
              <Input label="City or town" required autoComplete="address-level2" error={err("city")} {...register("city")} />
              <Input label="District" required error={err("district")} {...register("district")} />
              <Select label="State or union territory" required error={err("state_code")} {...register("state_code")}>
                <option value="">Choose…</option>
                {states.map((st) => <option key={st.code} value={st.code}>{st.name}</option>)}
              </Select>
              <Input label="PIN code" required inputMode="numeric" maxLength={6} autoComplete="postal-code" error={err("pin_code")} hint="6 digits, like 600001." {...register("pin_code")} />
              <Input label="Business email" type="email" autoComplete="email" error={err("business_email")} {...register("business_email")} />
              <Input label="Business phone" type="tel" autoComplete="tel" error={err("business_phone")} hint="Digits, spaces, + - and brackets." {...register("business_phone")} />
              <Input label="Website" className="sm:col-span-2" autoComplete="url" error={err("website")} hint="Optional, like www.example.com." {...register("website")} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Preferences" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Language" required error={err("language")} {...register("language")}>
                {ref.languages.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </Select>
              <Select label="Time zone" required error={err("timezone")} {...register("timezone")}>
                {tzs.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </div>
          </Card>
        </fieldset>

        <Card className="mt-6">
          <CardHeader title="Fixed when the workspace was created" description="These affect how your books are organised, so they can't be changed afterwards. Contact eGhai if one of them is wrong." />
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Financial year starts in" value={monthName} disabled readOnly />
            <Input label="Currency" value={data.base_currency} disabled readOnly />
            <Input label="Country" value={ref.countries.find((c) => c.code === data.country)?.name ?? data.country} disabled readOnly />
          </div>
        </Card>

        {editable && (
          <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex items-center justify-end gap-3 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
            <span className="mr-auto text-sm text-muted" aria-live="polite">{isDirty ? "You have unsaved changes." : ""}</span>
            <Button variant="secondary" disabled={!isDirty || isSubmitting} onClick={() => reset(toValues(data))}>Discard changes</Button>
            <Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button>
          </div>
        )}
      </form>
      <InvoicePaymentCard />
    </>
  );
}

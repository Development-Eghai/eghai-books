"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert, Card, CardHeader, EmptyState, PageHeader, PageSpinner, Skeleton } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, RadioGroup, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post, put, useApi } from "@/lib/api";
import { GST_TREATMENT_LABEL, type GstTreatment, type Party } from "@/lib/books/types";
import { applyFieldErrors, ErrorState, friendlyError } from "@/components/app/errors";
import { normaliseGstin, GstinLiveCheck } from "@/components/app/GstinLiveCheck";
import { ReadOnlyNotice, RequirePermission, useReference } from "@/components/app/helpers";
import type { GstinCheck } from "@/components/app/types";
import { invalidate, useWorkspace } from "@/components/app/workspace";
import { MoneyInput } from "@/components/books/shared";
import { amountError, amountOrNull, isZeroAmount, orNull } from "./amount";
import { needsGstin, PARTY_CFG, partyHref, type PartyKind } from "./party-config";

// Mirrors backend/app/schemas/books.py::PartyIn and services/masters.py::_clean_party (the server stays authoritative).
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const normalisePan = (v: string) => v.replace(/\s+/g, "").toUpperCase();
const max = (n: number) => `Use at most ${n} characters.`;

const schema = z.object({
  name: z.string().trim().min(2, "Enter the name (at least 2 characters).").max(200, max(200)),
  gst_treatment: z.enum(["registered", "unregistered", "composition", "consumer"]),
  gstin: z.string(),
  state_code: z.string(),
  pan: z.string().refine((v) => normalisePan(v) === "" || PAN_RE.test(normalisePan(v)), "A PAN has 5 letters, 4 digits and 1 letter, like ABCDE1234F."),
  address_line1: z.string().trim().max(200, max(200)),
  address_line2: z.string().trim().max(200, max(200)),
  city: z.string().trim().max(100, max(100)),
  pin_code: z.string().trim().max(10, max(10)),
  contact_person: z.string().trim().max(120, max(120)),
  email: z.string().trim().refine((v) => v === "" || EMAIL_RE.test(v), "Enter a valid email address."),
  phone: z.string().trim().max(32, max(32)),
  credit_period_days: z.string().trim().refine((v) => v === "" || (/^\d{1,4}$/.test(v) && Number(v) <= 3650), "Enter whole days, from 0 to 3650."),
  credit_limit: z.string().refine((v) => amountError(v, { decimals: 2, maxInt: 13 }) === null, "Enter an amount with at most 2 decimal places."),
  opening_balance: z.string().refine((v) => amountError(v, { decimals: 2, maxInt: 13 }) === null, "Enter an amount with at most 2 decimal places."),
  opening_type: z.enum(["Dr", "Cr"]),
  notes: z.string().trim().max(2000, max(2000)),
}).superRefine((v, ctx) => {
  if (needsGstin(v.gst_treatment)) {
    const g = normaliseGstin(v.gstin);
    if (!g) ctx.addIssue({ code: "custom", path: ["gstin"], message: "Enter the GSTIN, or choose 'Unregistered' if there is none." });
    else if (g.length !== 15) ctx.addIssue({ code: "custom", path: ["gstin"], message: "A GSTIN has 15 characters." });
  }
});
type Values = z.infer<typeof schema>;

const FIELDS = [
  "name", "gst_treatment", "gstin", "state_code", "pan", "address_line1", "address_line2", "city", "pin_code", "contact_person", "email", "phone",
  "credit_period_days", "credit_limit", "opening_balance", "opening_type", "notes",
] as const satisfies readonly (keyof Values)[];

const TREATMENT_HINT: Record<GstTreatment, string> = {
  registered: "Has a regular GST registration. A GSTIN is required.",
  composition: "Registered under the Composition scheme, which cannot charge GST separately. A GSTIN is required.",
  unregistered: "A business with no GST registration. No GSTIN.",
  consumer: "A private individual buying for personal use (B2C). No GSTIN.",
};
const TREATMENTS: GstTreatment[] = ["registered", "unregistered", "composition", "consumer"];

function blank(kind: PartyKind): Values {
  return {
    name: "", gst_treatment: "unregistered", gstin: "", state_code: "", pan: "", address_line1: "", address_line2: "", city: "", pin_code: "",
    contact_person: "", email: "", phone: "", credit_period_days: "", credit_limit: "", opening_balance: "", opening_type: PARTY_CFG[kind].natural, notes: "",
  };
}

function toValues(p: Party): Values {
  const ob = p.opening_balance;
  return {
    name: p.name, gst_treatment: p.gst_treatment, gstin: p.gstin ?? "", state_code: p.state_code ?? "", pan: p.pan ?? "",
    address_line1: p.address_line1 ?? "", address_line2: p.address_line2 ?? "", city: p.city ?? "", pin_code: p.pin_code ?? "",
    contact_person: p.contact_person ?? "", email: p.email ?? "", phone: p.phone ?? "",
    credit_period_days: p.credit_period_days == null ? "" : String(p.credit_period_days), credit_limit: p.credit_limit ?? "",
    opening_balance: ob && !isZeroAmount(ob.amount) ? ob.amount : "", opening_type: ob?.side ?? PARTY_CFG[p.kind].natural, notes: p.notes ?? "",
  };
}

// ------------------------------------------------------------------------------------------------ pages
/** `/new`: needs <kind>:create. */
export function PartyNewPage({ kind }: { kind: PartyKind }) {
  const cfg = PARTY_CFG[kind];
  return (
    <RequirePermission permission={`${cfg.resource}:create`} what={`adding ${cfg.ones}`}>
      <PageHeader title={`Add ${cfg.one}`} description={`Create a ${cfg.one} so you can record ${kind === "customer" ? "invoices and receipts" : "bills and payments"} against them.`} />
      <ReadOnlyNotice />
      <PartyForm kind={kind} />
    </RequirePermission>
  );
}

/** `/[id]/edit`: needs <kind>:edit. */
export function PartyEditPage({ kind, id }: { kind: PartyKind; id: string }) {
  const cfg = PARTY_CFG[kind];
  return (
    <RequirePermission permission={`${cfg.resource}:edit`} what={`editing ${cfg.ones}`}>
      <EditLoader kind={kind} id={id} />
    </RequirePermission>
  );
}

function EditLoader({ kind, id }: { kind: PartyKind; id: string }) {
  const cfg = PARTY_CFG[kind];
  const { data, error, isLoading, mutate } = useApi<Party>(`${cfg.api}/${id}`);
  const title = <PageHeader title={data ? `Edit ${data.name}` : `Edit ${cfg.one}`} description="Changes apply to new documents. Documents you already posted keep the details they were created with." />;
  if (error) {
    if (error.status === 404) {
      return <EmptyState title={`${cfg.One} not found`} description="It may have been deleted." action={<ButtonLink href={cfg.href} variant="secondary">Back to {cfg.ones}</ButtonLink>} />;
    }
    return <>{title}<ErrorState error={error} onRetry={() => void mutate()} title={`We couldn't load this ${cfg.one}`} /></>;
  }
  if (isLoading || !data) return <>{title}<PageSpinner /></>;
  return <>{title}<ReadOnlyNotice /><PartyForm key={data.id} kind={kind} party={data} /></>;
}

// ------------------------------------------------------------------------------------------------ the form
export function PartyForm({ kind, party }: { kind: PartyKind; party?: Party }) {
  const cfg = PARTY_CFG[kind];
  const router = useRouter();
  const toast = useToast();
  const { canEdit } = useWorkspace();
  const { ref } = useReference();
  const editing = !!party;
  const editable = canEdit(`${cfg.resource}:${editing ? "edit" : "create"}`);
  const [formError, setFormError] = useState<string | null>(null);
  const [check, setCheck] = useState<GstinCheck | null>(null);

  const { register, handleSubmit, control, watch, setValue, setError, setFocus, clearErrors, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: party ? toValues(party) : blank(kind),
  });
  const treatment = watch("gst_treatment");
  const gstin = watch("gstin");
  const err = (k: keyof Values) => errors[k]?.message;

  // A valid GSTIN fixes the state (first 2 digits) and the PAN (characters 3-12): fill them in and lock them. This is a
  // format + check-digit result only; it never means the GSTIN was verified on the GST portal.
  const gstinRegType = treatment === "composition" ? "composition" : "regular";
  const onCheck = useCallback((r: GstinCheck | null) => {
    setCheck(r);
    if (r?.valid) {
      if (r.state_code) setValue("state_code", r.state_code);
      if (r.pan) setValue("pan", r.pan);
    }
  }, [setValue]);
  const locked = needsGstin(treatment) && !!check?.valid && check.gstin === normaliseGstin(gstin);

  if (!ref) return <div className="space-y-4" aria-busy="true" aria-label="Loading form"><Skeleton className="h-64" /><Skeleton className="h-48" /></div>;
  const states = [...ref.states].sort((a, b) => a.name.localeCompare(b.name));
  const listHref = editing && party ? partyHref(kind, party.id) : cfg.href;

  async function onSubmit(v: Values) {
    setFormError(null);
    const withGstin = needsGstin(v.gst_treatment);
    const body = {
      kind,
      name: v.name.trim(),
      gst_treatment: v.gst_treatment,
      gstin: withGstin ? normaliseGstin(v.gstin) : null,
      pan: orNull(normalisePan(v.pan)),
      state_code: orNull(v.state_code),
      address_line1: orNull(v.address_line1),
      address_line2: orNull(v.address_line2),
      city: orNull(v.city),
      pin_code: orNull(v.pin_code),
      contact_person: orNull(v.contact_person),
      email: orNull(v.email),
      phone: orNull(v.phone),
      credit_period_days: v.credit_period_days.trim() === "" ? null : Number(v.credit_period_days),
      credit_limit: amountOrNull(v.credit_limit),
      notes: orNull(v.notes),
      opening_balance: amountOrNull(v.opening_balance) ?? "0",
      opening_type: v.opening_type,
    };
    try {
      const saved = editing && party ? await put<Party>(`${cfg.api}/${party.id}`, body) : await post<Party>(cfg.api, body);
      toast.success(editing ? `${cfg.One} saved.` : `${cfg.One} added.`);
      void invalidate(cfg.api, "/app/ledgers", "/app/dashboard", "/app/reports");
      router.push(partyHref(kind, saved.id));
    } catch (e) {
      const fieldErrors = e instanceof ApiError ? e.fields : {};
      const rest = applyFieldErrors(e, FIELDS, (name, er) => setError(name, er));
      setFormError(rest.length ? rest.join(" ") : Object.keys(fieldErrors).length ? "Please correct the highlighted fields." : friendlyError(e).message);
      const first = FIELDS.find((k) => k in fieldErrors);
      // the fieldset is disabled while submitting, so move focus once it is enabled again
      if (first) setTimeout(() => setFocus(first), 50);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <fieldset disabled={!editable || isSubmitting} className="space-y-6">
        <legend className="sr-only">{editing ? `Edit ${cfg.one}` : `New ${cfg.one}`}</legend>
        {formError && <Alert tone="danger">{formError}</Alert>}

        <Card>
          <CardHeader title={`${cfg.One} details`} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Name" required autoComplete="off" className="sm:col-span-2" error={err("name")}
              hint={kind === "customer" ? "The name that appears on invoices. It must be unique among your ledgers." : "The name as it appears on their bills. It must be unique among your ledgers."}
              {...register("name")} />

            <Controller name="gst_treatment" control={control} render={({ field }) => (
              <RadioGroup<GstTreatment>
                className="sm:col-span-2" name="gst_treatment" label="GST treatment" value={field.value} error={err("gst_treatment")}
                onChange={(v) => {
                  field.onChange(v);
                  if (!needsGstin(v)) { setValue("gstin", ""); setCheck(null); clearErrors("gstin"); }
                }}
                options={TREATMENTS.map((t) => ({ value: t, label: GST_TREATMENT_LABEL[t], hint: TREATMENT_HINT[t] }))}
              />
            )} />

            {needsGstin(treatment) && (
              <div className="sm:col-span-2">
                <Input label="GSTIN" required autoComplete="off" spellCheck={false} maxLength={20} placeholder="e.g. 33ABCDE1234F1Z7"
                  className="[&_input]:font-mono [&_input]:uppercase" error={err("gstin")} {...register("gstin")} />
                <GstinLiveCheck gstin={gstin} registrationType={gstinRegType} onResult={onCheck} />
              </div>
            )}

            <Select label="State or union territory" error={err("state_code")} disabled={locked || !editable || isSubmitting}
              hint={locked ? "Taken from the first two digits of the GSTIN."
                : kind === "customer" ? "Used as the default place of supply on invoices, which decides CGST + SGST or IGST. If blank, your own state is used."
                : "Needed to work out GST on purchase bills."}
              {...register("state_code")}>
              <option value="">Not specified</option>
              {states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </Select>
            <Input label="PAN" autoComplete="off" spellCheck={false} maxLength={12} className="[&_input]:font-mono [&_input]:uppercase" readOnly={locked}
              hint={locked ? "Taken from the GSTIN (characters 3 to 12)." : "Optional. 10 characters, like ABCDE1234F."} error={err("pan")} {...register("pan")} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Address and contact" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Address line 1" autoComplete="off" className="sm:col-span-2" error={err("address_line1")} {...register("address_line1")} />
            <Input label="Address line 2" autoComplete="off" className="sm:col-span-2" error={err("address_line2")} {...register("address_line2")} />
            <Input label="City or town" autoComplete="off" error={err("city")} {...register("city")} />
            <Input label="PIN code" inputMode="numeric" maxLength={10} autoComplete="off" error={err("pin_code")} hint="6 digits, like 600001." {...register("pin_code")} />
            <Input label="Contact person" autoComplete="off" error={err("contact_person")} {...register("contact_person")} />
            <Input label="Phone" type="tel" autoComplete="off" error={err("phone")} {...register("phone")} />
            <Input label="Email" type="email" autoComplete="off" className="sm:col-span-2" error={err("email")} {...register("email")} />
          </div>
        </Card>

        <Card>
          <CardHeader title={kind === "customer" ? "Credit terms" : "Payment terms"} description="Saved for your reference." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Credit period (days)" inputMode="numeric" maxLength={4} autoComplete="off" stepper={{ decimals: 0, max: 3650 }} error={err("credit_period_days")}
              hint={kind === "customer" ? "Days you usually allow them to pay." : "Days they usually allow you to pay."} {...register("credit_period_days")} />
            <Controller name="credit_limit" control={control} render={({ field }) => (
              <MoneyInput label="Credit limit (₹)" value={field.value} onChange={field.onChange} error={err("credit_limit")}
                hint={kind === "customer" ? "Invoices are not blocked when a customer goes over this limit." : "The most you want to owe this supplier."} />
            )} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Opening balance" description={cfg.openingHint} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller name="opening_balance" control={control} render={({ field }) => (
              <MoneyInput label="Opening balance (₹)" value={field.value} onChange={field.onChange} error={err("opening_balance")}
                hint="This is a starting figure, not an invoice. Documents you create later add to it." />
            )} />
            <Select label="Balance side" error={err("opening_type")}
              hint={kind === "customer" ? "Dr = they owe you (the usual case). Cr = you owe them." : "Cr = you owe them (the usual case). Dr = they owe you."}
              {...register("opening_type")}>
              {kind === "customer"
                ? <><option value="Dr">Dr: they owe you</option><option value="Cr">Cr: you owe them</option></>
                : <><option value="Cr">Cr: you owe them</option><option value="Dr">Dr: they owe you</option></>}
            </Select>
          </div>
        </Card>

        <Card>
          <CardHeader title="Notes" />
          <Textarea label="Internal notes" error={err("notes")} hint="Only your team sees these. Up to 2000 characters." {...register("notes")} />
        </Card>
      </fieldset>

      {!editable && <Alert tone="info" className="mt-6">You can view this form but not save changes. {editing ? "" : "Your role or subscription does not allow adding records."}</Alert>}
      <div className="sticky bottom-0 z-10 -mx-3 mt-6 flex items-center justify-end gap-3 border-t border-line bg-white/95 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <Link href={listHref} className="inline-flex h-10 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-medium text-ink hover:bg-canvas">Cancel</Link>
        {editable && <Button type="submit" loading={isSubmitting}>{editing ? "Save changes" : `Save ${cfg.one}`}</Button>}
      </div>
    </form>
  );
}

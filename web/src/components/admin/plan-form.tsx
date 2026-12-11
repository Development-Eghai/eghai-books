"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Alert } from "@/components/ui/layout";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/form";
import { post, patch } from "@/lib/api";
import { useToast } from "@/components/ui/toast";
import { ActionModal } from "./action-modal";
import { BASELINE_FEATURES } from "./entitlements";
import type { AdminPlan, Catalogue, PlanBody } from "./types";
import { useRunner } from "./use-runner";

const money = z.string().trim().regex(/^(\d{1,8}(\.\d{1,2})?)?$/, "Enter an amount like 999 or 999.50, or leave blank.");
const wholeOrBlank = (min: number, max?: number) =>
  z.string().trim().refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min && (max === undefined || Number(v) <= max)),
    { message: max !== undefined ? `Enter a whole number from ${min} to ${max}, or leave blank.` : `Enter a whole number of ${min} or more, or leave blank.` });

const schema = z.object({
  name: z.string().trim().min(2, "Enter a plan name of at least 2 characters.").max(100),
  code: z.string().trim().regex(/^([a-z0-9][a-z0-9_-]{1,39})?$/, "Use lowercase letters, numbers, - or _ (2–40 characters)."),
  tagline: z.string().trim().max(200, "Keep the tagline under 200 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2000 characters."),
  kind: z.enum(["trial", "free", "paid", "enterprise"]),
  monthly_price: money,
  annual_price: money,
  currency: z.string().trim().length(3, "Use a 3-letter currency code, e.g. INR."),
  trial_days: wholeOrBlank(0, 365),
  gst_treatment: z.enum(["exclusive", "inclusive", "exempt"]),
  gst_rate_percent: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a rate like 18 or 12.5.").refine((v) => Number(v) <= 100, "The rate cannot exceed 100."),
  max_users: wholeOrBlank(1),
  max_companies: wholeOrBlank(1),
  max_branches: wholeOrBlank(1),
  storage_mb: wholeOrBlank(1),
  display_order: z.string().trim().regex(/^\d{1,5}$/, "Enter a whole number."),
  status: z.enum(["draft", "active", "inactive"]),
  is_featured: z.boolean(),
});
type Values = z.infer<typeof schema>;

const blankToNull = (s: string) => (s.trim() === "" ? null : s.trim());
const intOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

export function planToBody(p: AdminPlan, patchFields: Partial<PlanBody> = {}): PlanBody {
  return {
    name: p.name, tagline: p.tagline, description: p.description, kind: p.kind, monthly_price: p.monthly_price, annual_price: p.annual_price,
    currency: p.currency, trial_days: p.trial_days, gst_treatment: p.gst_treatment, gst_rate_percent: p.gst_rate_percent,
    max_users: p.limits.users, max_companies: p.limits.companies, max_branches: p.limits.branches, storage_mb: p.limits.storage_mb,
    display_order: p.display_order, status: p.status, is_featured: p.is_featured, features: p.feature_keys, ...patchFields,
  };
}

/** Create / edit a plan. PATCH replaces every field on the server, so the whole plan is always sent. */
export function PlanFormModal({ plan, catalogue, onClose, onSaved }: { plan?: AdminPlan; catalogue: Catalogue; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const editing = !!plan;
  const [features, setFeatures] = useState<Set<string>>(new Set([...(plan?.feature_keys ?? []), ...BASELINE_FEATURES]));
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: plan?.name ?? "", code: plan?.code ?? "", tagline: plan?.tagline ?? "", description: plan?.description ?? "", kind: plan?.kind ?? "paid",
      monthly_price: plan?.monthly_price ?? "", annual_price: plan?.annual_price ?? "", currency: plan?.currency ?? "INR",
      trial_days: plan?.trial_days === null || plan?.trial_days === undefined ? "" : String(plan.trial_days),
      gst_treatment: plan?.gst_treatment ?? "exclusive", gst_rate_percent: plan?.gst_rate_percent ?? "18",
      max_users: plan?.limits.users == null ? "" : String(plan.limits.users), max_companies: plan?.limits.companies == null ? "" : String(plan.limits.companies),
      max_branches: plan?.limits.branches == null ? "" : String(plan.limits.branches), storage_mb: plan?.limits.storage_mb == null ? "" : String(plan.limits.storage_mb),
      display_order: String(plan?.display_order ?? 100), status: plan?.status ?? "draft", is_featured: plan?.is_featured ?? false,
    },
  });
  const err = (k: keyof Values) => errors[k]?.message ?? fields[k];

  const groups = new Map<string, typeof catalogue.features>();
  for (const f of catalogue.features) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);

  const submit = handleSubmit(async (v) => {
    const body: PlanBody = {
      ...(editing ? {} : { code: blankToNull(v.code) ?? undefined }),
      name: v.name.trim(), tagline: blankToNull(v.tagline), description: blankToNull(v.description), kind: v.kind,
      monthly_price: blankToNull(v.monthly_price), annual_price: blankToNull(v.annual_price), currency: v.currency.toUpperCase(),
      trial_days: intOrNull(v.trial_days), gst_treatment: v.gst_treatment, gst_rate_percent: v.gst_rate_percent,
      max_users: intOrNull(v.max_users), max_companies: intOrNull(v.max_companies), max_branches: intOrNull(v.max_branches), storage_mb: intOrNull(v.storage_mb),
      display_order: Number(v.display_order), status: v.status, is_featured: v.is_featured, features: Array.from(features),
    };
    const res = await run(() => (editing ? patch<AdminPlan>(`/admin/plans/${plan!.id}`, body, { admin: true }) : post<AdminPlan>("/admin/plans", body, { admin: true })));
    if (res.ok) {
      toast.success(editing ? `Plan “${v.name.trim()}” updated.` : `Plan “${v.name.trim()}” created.`);
      onSaved();
      onClose();
    }
  });

  // server-side field errors that match a form control are shown next to it
  const serverOnly = Object.entries(fields).filter(([k]) => !(k in schema.shape) && k !== "features");

  return (
    <ActionModal
      title={editing ? `Edit plan: ${plan!.name}` : "Create plan"} size="xl" confirmLabel={editing ? "Save plan" : "Create plan"}
      busy={busy} message={message} onSubmit={() => void submit()} onClose={onClose}
      description="Plans are data-driven: prices, limits and features here drive the public pricing page and new subscriptions."
    >
      <Alert tone="info">Edits apply to <strong>new</strong> subscriptions. Existing licences keep the entitlements they were issued with.</Alert>
      {serverOnly.length > 0 && <Alert tone="danger">{serverOnly.map(([k, m]) => `${k}: ${m}`).join(" · ")}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Name" required error={err("name")} {...register("name")} />
        <Input label="Code" disabled={editing} error={err("code")} placeholder="auto from name" autoCapitalize="none" spellCheck={false}
          hint={editing ? "The code cannot be changed after creation." : "Short unique identifier, e.g. professional. Leave blank to generate from the name."} {...register("code")} />
        <Input label="Tagline" className="sm:col-span-2" error={err("tagline")} {...register("tagline")} />
        <Textarea label="Description" className="sm:col-span-2" rows={2} error={err("description")} {...register("description")} />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Type" error={err("kind")} {...register("kind")}>
          <option value="trial">Trial</option><option value="free">Free</option><option value="paid">Paid</option><option value="enterprise">Enterprise</option>
        </Select>
        <Select label="Status" error={err("status")} hint="Only active plans are public." {...register("status")}>
          <option value="draft">Draft</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </Select>
        <Input label="Display order" inputMode="numeric" stepper={{ decimals: 0 }} error={err("display_order")} hint="Lower shows first." {...register("display_order")} />
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Input label="Monthly price" inputMode="decimal" stepper={{ decimals: 2 }} placeholder="blank = not sold" error={err("monthly_price")} {...register("monthly_price")} />
        <Input label="Annual price" inputMode="decimal" stepper={{ decimals: 2 }} placeholder="blank = not sold" error={err("annual_price")} {...register("annual_price")} />
        <Input label="Currency" maxLength={3} error={err("currency")} {...register("currency")} />
        <Input label="Trial days" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="blank = default" error={err("trial_days")} hint="Overrides the platform default." {...register("trial_days")} />
        <Select label="GST treatment" error={err("gst_treatment")} {...register("gst_treatment")}>
          <option value="exclusive">Exclusive (added on top)</option><option value="inclusive">Inclusive (in the price)</option><option value="exempt">Exempt</option>
        </Select>
        <Input label="GST rate %" inputMode="decimal" stepper={{ decimals: 2 }} error={err("gst_rate_percent")} {...register("gst_rate_percent")} />
      </div>
      <p className="-mt-2 text-xs text-muted">Leave a price blank if the plan is not sold at that interval (shown as “contact sales” where applicable). Prices are never calculated in the browser.</p>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Limits</legend>
        <div className="grid gap-4 sm:grid-cols-4">
          <Input label="Users" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="Unlimited" error={err("max_users")} {...register("max_users")} />
          <Input label="Companies" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="Unlimited" error={err("max_companies")} {...register("max_companies")} />
          <Input label="Branches per company" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="Unlimited" error={err("max_branches")} {...register("max_branches")} />
          <Input label="Storage (MB)" inputMode="numeric" stepper={{ decimals: 0 }} placeholder="Unlimited" error={err("storage_mb")} {...register("storage_mb")} />
        </div>
        <p className="mt-1 text-xs text-muted">Blank means Unlimited.</p>
      </fieldset>

      <Checkbox label="Featured plan" hint="Highlighted on the public pricing page." {...register("is_featured")} />

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Features included</legend>
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from(groups.entries()).map(([group, feats]) => (
            <div key={group}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{group}</p>
              <div className="space-y-1.5">
                {feats.map((f) => {
                  const locked = BASELINE_FEATURES.has(f.key);
                  return (
                    <Checkbox
                      key={f.key} label={f.label} hint={locked ? "Included in every plan" : undefined} disabled={locked} checked={locked || features.has(f.key)}
                      onChange={(e) => setFeatures((s) => { const n = new Set(s); if (e.target.checked) n.add(f.key); else n.delete(f.key); return n; })}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {fields.features && <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{fields.features}</p>}
      </fieldset>
    </ActionModal>
  );
}


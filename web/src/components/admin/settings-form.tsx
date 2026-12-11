"use client";

import { useEffect, useState } from "react";
import { Alert, Card, CardHeader, Skeleton } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, RadioGroup } from "@/components/ui/form";
import { put, useApi } from "@/lib/api";
import { useToast } from "@/components/ui/toast";
import { digitsOnly } from "./helpers";
import { ErrorState, RequirePermission } from "./ui";
import { useRunner } from "./use-runner";
import type { PlatformSettings } from "./types";

type Draft = { expiry_policy: PlatformSettings["expiry_policy"]; require_account_approval: boolean; default_trial_days: string; default_grace_days: string; retention_days_after_closure: string };

const toDraft = (s: PlatformSettings): Draft => ({
  expiry_policy: s.expiry_policy, require_account_approval: s.require_account_approval, default_trial_days: String(s.default_trial_days),
  default_grace_days: String(s.default_grace_days), retention_days_after_closure: String(s.retention_days_after_closure),
});

export function SettingsForm() {
  const toast = useToast();
  const { data, error, mutate } = useApi<{ settings: PlatformSettings }>("/admin/settings", { admin: true });
  const { busy, message, fields, run } = useRunner();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});

  useEffect(() => { if (data && !draft) setDraft(toDraft(data.settings)); }, [data, draft]);
  const saved = data ? toDraft(data.settings) : null;
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const err = (k: string) => errs[k] ?? fields[k];

  async function save() {
    if (!draft || !saved) return;
    const e: Record<string, string> = {};
    for (const k of ["default_trial_days", "default_grace_days", "retention_days_after_closure"] as const) {
      const v = draft[k];
      if (v === "" || Number(v) > 3650) e[k] = "Enter a whole number of days from 0 to 3650.";
    }
    setErrs(e);
    if (Object.keys(e).length) return;
    const values: Record<string, unknown> = {};
    if (draft.expiry_policy !== saved.expiry_policy) values.expiry_policy = draft.expiry_policy;
    if (draft.require_account_approval !== saved.require_account_approval) values.require_account_approval = draft.require_account_approval;
    for (const k of ["default_trial_days", "default_grace_days", "retention_days_after_closure"] as const) if (draft[k] !== saved[k]) values[k] = Number(draft[k]);
    const res = await run(() => put<{ settings: PlatformSettings }>("/admin/settings", { values }, { admin: true }));
    if (res.ok) {
      toast.success("Settings saved.");
      setDraft(toDraft(res.value.settings));
      await mutate(res.value, { revalidate: false });
    }
  }

  return (
    <RequirePermission perm="settings.manage">
      <div className="mb-6">
        <h1 className="text-xl font-semibold sm:text-2xl">Settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">Platform-wide behaviour. Changes take effect immediately for every client and are recorded in the audit log.</p>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void mutate()} />
      ) : !draft ? (
        <div className="space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>
      ) : (
        <form className="max-w-3xl space-y-5" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
          {message && <Alert tone="danger">{message}</Alert>}

          <Card>
            <CardHeader title="When a subscription expires" description="What clients can do once their licence and any grace period have ended. Nothing is ever deleted on expiry." />
            <RadioGroup
              name="expiry-policy" value={draft.expiry_policy} onChange={(v) => setDraft({ ...draft, expiry_policy: v })} error={err("expiry_policy")}
              options={[
                { value: "read_only", label: "Read-only (recommended)", hint: "Clients can still sign in, view and export their data, but cannot create or change records until they renew." },
                { value: "block_all", label: "Block access", hint: "Clients are blocked from the workspace until they renew." },
              ]}
            />
          </Card>

          <Card>
            <CardHeader title="Registration" />
            <Checkbox
              label="Require account approval" checked={draft.require_account_approval} onChange={(e) => setDraft({ ...draft, require_account_approval: e.target.checked })}
              hint="New sign-ups wait for an admin to approve them (Clients, filter Pending approval) before their trial starts. When off, new accounts start a trial immediately."
              error={err("require_account_approval")}
            />
          </Card>

          <Card>
            <CardHeader title="Defaults" />
            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="Default trial days" inputMode="numeric" stepper={{ decimals: 0 }} value={draft.default_trial_days} onChange={(e) => setDraft({ ...draft, default_trial_days: digitsOnly(e.target.value) })}
                error={err("default_trial_days")} hint="Used when a plan has no trial length of its own." />
              <Input label="Default grace days" inputMode="numeric" stepper={{ decimals: 0 }} value={draft.default_grace_days} onChange={(e) => setDraft({ ...draft, default_grace_days: digitsOnly(e.target.value) })}
                error={err("default_grace_days")} hint="Full access continues this many days after a paid or enterprise licence issued from the console expires." />
              <Input label="Retention after closure (days)" inputMode="numeric" stepper={{ decimals: 0 }} value={draft.retention_days_after_closure}
                onChange={(e) => setDraft({ ...draft, retention_days_after_closure: digitsOnly(e.target.value) })} error={err("retention_days_after_closure")}
                hint="How long a closed account's data is kept. Recorded as policy; no automatic deletion runs in this release." />
            </div>
          </Card>

          <div className="flex items-center gap-3">
            <Button type="submit" loading={busy} disabled={!dirty}>Save settings</Button>
            {dirty && <Button variant="ghost" onClick={() => { if (data) { setDraft(toDraft(data.settings)); setErrs({}); } }}>Discard changes</Button>}
            {!dirty && <span className="text-sm text-muted">No unsaved changes.</span>}
          </div>
        </form>
      )}
    </RequirePermission>
  );
}

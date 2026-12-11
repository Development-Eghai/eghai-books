"use client";

import { useState } from "react";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { friendlyError } from "./errors";
import { TwoFactorCard } from "./TwoFactorCard";
import { useWorkspace } from "./workspace";

function ChangePasswordCard() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const local: Record<string, string> = {};
    if (!current) local.current_password = "Enter your current password.";
    if (next.length < 10) local.new_password = "Use at least 10 characters.";
    if (confirm !== next) local.confirm = "The two passwords do not match.";
    setFields(local);
    setGeneral(null);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await post("/auth/change-password", { current_password: current, new_password: next });
      toast.success("Password changed. Other devices were signed out.");
      setCurrent(""); setNext(""); setConfirm("");
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setGeneral(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Change password" description="Choose a password you don't use anywhere else. Other devices are signed out when you change it." />
      <form onSubmit={submit} noValidate className="max-w-md space-y-4">
        {general && <Alert tone="danger">{general}</Alert>}
        <Input label="Current password" type="password" required autoComplete="current-password" value={current} error={fields.current_password} onChange={(e) => setCurrent(e.target.value)} />
        <Input label="New password" type="password" required autoComplete="new-password" value={next} error={fields.new_password}
          hint="At least 10 characters, mixing three of: lowercase, uppercase, numbers, symbols. Don't include your name or email." onChange={(e) => setNext(e.target.value)} />
        <Input label="Confirm new password" type="password" required autoComplete="new-password" value={confirm} error={fields.confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" loading={busy}>Change password</Button>
      </form>
    </Card>
  );
}

export function SecurityPage() {
  const { user, ws } = useWorkspace();
  return (
    <>
      <PageHeader title="Security" description="Protect your own sign-in. These settings apply to your account in every business you belong to." />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Your account" />
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs font-medium uppercase tracking-wide text-muted">Name</dt><dd className="mt-0.5">{user.full_name}</dd></div>
            <div><dt className="text-xs font-medium uppercase tracking-wide text-muted">Email</dt><dd className="mt-0.5 break-all">{user.email}</dd></div>
            <div><dt className="text-xs font-medium uppercase tracking-wide text-muted">Role in {ws.tenant.name}</dt><dd className="mt-0.5"><Badge tone="brand">{ws.role.label}</Badge></dd></div>
          </dl>
        </Card>
        <ChangePasswordCard />
        <TwoFactorCard />
      </div>
    </>
  );
}

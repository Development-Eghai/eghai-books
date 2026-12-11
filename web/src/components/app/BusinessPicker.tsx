"use client";

import { useState } from "react";
import { Landmark } from "lucide-react";
import { Card, Badge } from "@/components/ui/layout";
import { Button, Spinner } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { post } from "@/lib/api";
import { signOut } from "@/lib/session";
import type { Workspace } from "@/lib/types";
import { useReportError } from "./errors";
import { resetAllData } from "./workspace";

/** Shown when the user belongs to one or more businesses but none is selected for this session. */
export function BusinessPicker({ tenants }: { tenants: Workspace["tenants"] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const report = useReportError();
  const toast = useToast();

  async function choose(id: string) {
    setBusy(id);
    try {
      await post("/app/switch", { tenant_id: id });
      await resetAllData();
    } catch (e) {
      report(e);
      setBusy(null);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center bg-canvas px-4 py-10">
      <p className="font-display text-sm font-semibold tracking-tight text-muted">eGhai Books</p>
      <Card className="mt-8 w-full max-w-md">
        <h1 className="text-xl font-semibold">Choose a business</h1>
        <p className="mt-1 text-sm text-muted">You belong to more than one business. Pick the one you want to work in. You can switch later from the top bar.</p>
        <ul className="mt-4 space-y-2">
          {tenants.map((t) => (
            <li key={t.id}>
              <button
                type="button" disabled={!t.active || busy !== null} onClick={() => void choose(t.id)}
                className="flex w-full items-center gap-3 rounded-lg border border-line px-3.5 py-3 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Landmark size={18} className="shrink-0 text-brand-700" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{t.name}</span>
                  <span className="block text-xs text-muted">{t.client_code} · {t.role}</span>
                </span>
                {busy === t.id ? <Spinner className="text-brand-600" /> : !t.active ? <Badge tone="warning">Not active</Badge> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-5 border-t border-line-soft pt-3">
          <Button variant="ghost" size="sm" onClick={() => { toast.info("Signing out…"); void signOut(); }}>Sign out</Button>
        </div>
      </Card>
    </main>
  );
}

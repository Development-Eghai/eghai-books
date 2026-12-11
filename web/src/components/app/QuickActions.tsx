"use client";

import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/layout";
import { QUICK_ACTIONS } from "./modules";
import { useWorkspace } from "./workspace";

/**
 * Shortcuts to the real "create" and report screens. Actions the user's role cannot perform are hidden (the server still
 * enforces every permission). When the licence is read-only, actions that create something are shown but disabled, with
 * the reason, instead of links that would only fail.
 */
export function QuickActions() {
  const { can, writable, ws } = useWorkspace();
  const visible = QUICK_ACTIONS.filter((a) => !a.permission || can(a.permission));
  if (visible.length === 0) return null;
  const blocked = (a: (typeof visible)[number]) => !writable && !!a.permission?.endsWith(":create");
  const anyBlocked = visible.some(blocked);

  return (
    <Card>
      <CardHeader title="Quick actions" description="Jump straight to the things you do most." />
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((a) => {
          const Icon = a.icon;
          if (blocked(a)) {
            return (
              <li key={a.key} aria-disabled="true"
                className="flex cursor-not-allowed items-center gap-3 rounded-lg border border-dashed border-line bg-canvas/60 px-3 py-3 text-muted">
                <Icon size={18} className="shrink-0" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{a.label}</span>
                  <span className="block text-[11px] font-medium">Unavailable: subscription is read-only</span>
                </span>
              </li>
            );
          }
          return (
            <li key={a.key}>
              <Link href={a.href}
                className="flex items-center gap-3 rounded-lg border border-line bg-white px-3 py-3 text-ink transition-colors hover:border-brand-300 hover:bg-brand-50/40">
                <Icon size={18} className="shrink-0 text-brand-700" aria-hidden />
                <span className="min-w-0 truncate text-sm font-medium">{a.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {anyBlocked && (
        <p className="mt-3 text-xs text-muted">
          {ws.license.reason ?? "Your subscription is not active."} You can still view your data and reports.{" "}
          {can("subscription:view") && <Link href="/app/settings/subscription" className="font-medium text-brand-700 underline underline-offset-2">View subscription</Link>}
        </p>
      )}
    </Card>
  );
}

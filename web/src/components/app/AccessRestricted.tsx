"use client";

import { ShieldAlert } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/layout";
import { LICENSE_STATE_LABEL } from "./helpers";
import { useWorkspace } from "./workspace";

/** Pages that must stay reachable even when the server blocks the workspace (subscription, support, own security). */
export const ALWAYS_REACHABLE = ["/app/settings/subscription", "/app/support", "/app/settings/security", "/app/settings/export"];

const COPY: Record<string, string> = {
  suspended: "This account is suspended. Please contact eGhai support to restore access.",
  pending_approval: "Your account is waiting for approval from the eGhai team. You will be able to use the workspace once it is approved.",
  pending_payment: "Payment is required to activate this subscription. Please contact eGhai to complete it.",
  expired: "Your subscription has expired and access is restricted until you renew.",
  terminated: "This account has been closed.",
  rejected: "This registration was not approved.",
};

/** Shown in place of a page when the server reports `license.access === "blocked"`. */
export function AccessRestricted() {
  const { ws, can } = useWorkspace();
  const l = ws.license;
  return (
    <EmptyState
      icon={<ShieldAlert size={32} aria-hidden />}
      title={`${LICENSE_STATE_LABEL[l.state] ?? "Access restricted"}: this section is unavailable`}
      description={COPY[l.state] ?? l.reason ?? "Your workspace is not available right now."}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          {can("subscription:view") && <ButtonLink href="/app/settings/subscription">View subscription</ButtonLink>}
          <ButtonLink href="/contact" variant="secondary">Contact eGhai</ButtonLink>
        </div>
      }
    />
  );
}

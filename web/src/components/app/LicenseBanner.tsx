"use client";

import clsx from "clsx";
import Link from "next/link";
import { AlertTriangle, Clock, Info, ShieldAlert } from "lucide-react";
import { date } from "@/lib/format";
import { useWorkspace } from "./workspace";

/** Dashboard alert codes that this banner already says, so the dashboard does not repeat them. */
export const BANNER_ALERT_CODES = ["trial_ending", "grace_period", "expired", "pending_approval"];

interface Notice { tone: "info" | "warning" | "danger"; text: string; cta?: string }

function dayWord(n: number) { return n === 1 ? "1 day" : `${n} days`; }

/**
 * Explains the licence state to the user. Everything shown here is derived by the SERVER (`workspace.license`); this
 * component only words it. It never decides what the user may do.
 */
export function LicenseBanner() {
  const { ws, can } = useWorkspace();
  const l = ws.license;
  const d = l.days_remaining;
  let n: Notice | null = null;

  switch (l.state) {
    case "trial":
      if (d !== null && d <= 7) {
        n = { tone: "warning", cta: "View plans",
          text: d <= 0 ? "Your free trial ends today. Choose a plan to keep adding entries." : `Your free trial ends in ${dayWord(d)}. Choose a plan to keep adding entries.` };
      }
      break;
    case "grace_period":
      n = { tone: "warning", cta: "Renew",
        text: `Your subscription has expired and is in a grace period${l.grace_ends_at ? ` until ${date(l.grace_ends_at)}` : ""}. Renew to avoid restrictions.` };
      break;
    case "expired":
      n = l.access === "read_only"
        ? { tone: "danger", cta: "Renew", text: "Your subscription has expired. You can view and export your data; new entries are blocked until you renew." }
        : { tone: "danger", cta: "Renew", text: "Your subscription has expired and access is restricted until you renew." };
      break;
    case "suspended":
      n = { tone: "danger", cta: "View details", text: "This account is suspended. Please contact eGhai support to restore access." };
      break;
    case "pending_approval":
      n = { tone: "info", cta: "View details", text: "Your account is waiting for approval from the eGhai team. Features unlock once it is approved." };
      break;
    case "pending_payment":
      n = { tone: "warning", cta: "View details", text: "Payment is required to activate your subscription." };
      break;
    case "cancelled":
      if (d !== null && d >= 0) n = { tone: "info", cta: "View subscription", text: `Your subscription is cancelled and ends in ${dayWord(d)}.` };
      break;
    case "terminated": case "rejected": case "none": case "not_started": case "setup_incomplete":
      n = { tone: "danger", cta: "View details", text: l.reason ?? "Your account is not active." };
      break;
    default:
      break; // active, lifetime, free_approved, trial with time left: nothing to say
  }
  if (!n) return null;

  const Icon = n.tone === "danger" ? ShieldAlert : n.tone === "warning" ? AlertTriangle : l.state === "pending_approval" ? Clock : Info;
  return (
    <div
      role={n.tone === "danger" ? "alert" : "status"}
      className={clsx(
        "no-print border-b px-3 py-2.5 text-sm sm:px-5",
        n.tone === "danger" && "border-[#f1c9c5] bg-danger-50 text-danger-700",
        n.tone === "warning" && "border-[#f2dcae] bg-warn-50 text-[#7a5212]",
        n.tone === "info" && "border-[#c9ddef] bg-info-50 text-info-600",
      )}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1">
        <Icon size={16} className="shrink-0" aria-hidden />
        <p className="min-w-0 flex-1 font-medium">{n.text}</p>
        {can("subscription:view") && n.cta && (
          <Link href="/app/settings/subscription" className="shrink-0 font-semibold underline underline-offset-2">{n.cta}</Link>
        )}
      </div>
    </div>
  );
}

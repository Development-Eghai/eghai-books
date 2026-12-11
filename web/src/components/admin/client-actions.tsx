"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { post } from "@/lib/api";
import { adminCan } from "@/lib/session";
import { ActionMenu, type MenuGroup } from "./action-menu";
import { ReasonDialog } from "./action-modal";
import { ChangePlanDialog, ConfirmActionDialog, ExtendDialog, LimitsDialog, NotifyDialog, NoteDialog } from "./client-action-dialogs";
import { GrantFreeAccessModal } from "./grant-free-access-modal";
import type { ClientDetail } from "./types";

type Dlg =
  | "grant" | "extend" | "plan" | "limits" | "sub_suspend" | "sub_reactivate" | "sub_cancel" | "sub_terminate"
  | "approve" | "reject" | "acct_suspend" | "acct_reactivate" | "notify" | "reset" | "note";

/** Header buttons (Grant free access + Actions menu) and every dialog behind them. All actions call the real API. */
export function ClientActions({ detail, permissions, onChanged }: { detail: ClientDetail; permissions: string[]; onChanged: () => void }) {
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const can = (p: string) => adminCan(permissions, p);
  const { tenant, access, owner } = detail;
  const id = tenant.id;
  const close = () => setDlg(null);
  const open = (d: Dlg) => () => setDlg(d);

  const closed = tenant.status === "terminated" || tenant.status === "closed";
  const hasSub = !!access.subscription_id;
  const subStatus = access.subscription_status;
  const manage = can("subscriptions.manage");
  const noSub = hasSub ? undefined : "This client has no current subscription.";

  const groups: MenuGroup[] = [
    {
      label: "Subscription and access",
      items: [
        ...(can("subscriptions.grant_free") ? [{ key: "grant", label: "Grant free access…", onSelect: open("grant"), disabled: closed, disabledReason: "This account is closed." }] : []),
        ...(manage ? [
          { key: "extend", label: "Extend subscription…", onSelect: open("extend"), disabled: !hasSub || access.is_lifetime || access.expires_at === null || subStatus === "terminated", disabledReason: noSub ?? (subStatus === "terminated" ? "A terminated subscription cannot be extended." : "Lifetime access never expires.") },
          { key: "plan", label: "Change plan…", onSelect: open("plan"), disabled: !hasSub, disabledReason: noSub },
          { key: "limits", label: "Modify limits & features…", hint: "Includes bonus users and storage", onSelect: open("limits"), disabled: !access.license_id, disabledReason: "This client has no licence yet." },
          ...(subStatus === "suspended"
            ? [{ key: "sub_reactivate", label: "Reactivate subscription…", onSelect: open("sub_reactivate") }]
            : [{ key: "sub_suspend", label: "Suspend subscription…", onSelect: open("sub_suspend"), disabled: !hasSub || subStatus === "terminated", disabledReason: noSub ?? "Already terminated." }]),
          { key: "sub_cancel", label: "Cancel subscription…", onSelect: open("sub_cancel"), disabled: !hasSub || subStatus === "cancelled" || subStatus === "terminated", disabledReason: noSub ?? "Already cancelled or terminated." },
          { key: "sub_terminate", label: "Terminate subscription…", tone: "danger" as const, onSelect: open("sub_terminate"), disabled: !hasSub || subStatus === "terminated", disabledReason: noSub ?? "Already terminated." },
        ] : []),
      ],
    },
    {
      label: "Account",
      items: [
        ...(can("clients.approve") && tenant.approval_status === "pending" ? [
          { key: "approve", label: "Approve registration…", onSelect: open("approve") },
          { key: "reject", label: "Reject registration…", tone: "danger" as const, onSelect: open("reject") },
        ] : []),
        ...(can("clients.suspend") ? [
          tenant.status === "suspended"
            ? { key: "acct_reactivate", label: "Reactivate account…", onSelect: open("acct_reactivate") }
            : { key: "acct_suspend", label: "Suspend account…", tone: "danger" as const, onSelect: open("acct_suspend"), disabled: closed || tenant.status === "pending_setup", disabledReason: closed ? "This account is closed." : "Setup is not finished yet." },
        ] : []),
      ],
    },
    {
      label: "Communication",
      items: [
        ...(can("clients.write") ? [{ key: "notify", label: "Send notification email…", onSelect: open("notify") }] : []),
        ...(can("clients.reset_password") ? [{ key: "reset", label: "Send password-reset email…", onSelect: open("reset") }] : []),
        ...(can("clients.write") ? [{ key: "note", label: "Add internal note…", onSelect: open("note") }] : []),
      ],
    },
  ];
  const hasAnyAction = groups.some((g) => g.items.length > 0);

  const base = `/admin/clients/${id}`;
  const status = (action: string) => (reason: string) => post(`${base}/subscription/${action}`, { reason }, { admin: true });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {can("subscriptions.grant_free") && (
          <Button icon={<Gift className="h-4 w-4" aria-hidden="true" />} onClick={open("grant")} disabled={closed}>Grant free access</Button>
        )}
        {hasAnyAction && <ActionMenu label="Actions" groups={groups} />}
      </div>

      {dlg === "grant" && (
        <GrantFreeAccessModal tenantId={id} businessName={tenant.name} currentPlanId={access.plan_id} permissions={permissions} onClose={close} onDone={onChanged} />
      )}
      {dlg === "extend" && <ExtendDialog tenantId={id} expiresAt={access.expires_at} onClose={close} onDone={onChanged} />}
      {dlg === "plan" && <ChangePlanDialog tenantId={id} currentPlanId={access.plan_id} onClose={close} onDone={onChanged} />}
      {dlg === "limits" && <LimitsDialog tenantId={id} detail={detail} onClose={close} onDone={onChanged} />}
      {dlg === "notify" && <NotifyDialog tenantId={id} ownerEmail={owner.email} onClose={close} onDone={onChanged} />}
      {dlg === "note" && <NoteDialog tenantId={id} onClose={close} onDone={onChanged} />}

      {dlg === "sub_suspend" && (
        <ReasonDialog title="Suspend subscription" confirmLabel="Suspend subscription" tone="danger" minLength={5}
          description="The client is blocked from using eGhai Books until the subscription is reactivated. Their data is kept."
          successMessage="Subscription suspended." onSubmit={status("suspend")} onDone={onChanged} onClose={close} />
      )}
      {dlg === "sub_reactivate" && (
        <ReasonDialog title="Reactivate subscription" confirmLabel="Reactivate" minLength={5}
          description="Restores access according to the existing dates. An expired subscription stays expired."
          successMessage="Subscription reactivated." onSubmit={status("reactivate")} onDone={onChanged} onClose={close} />
      )}
      {dlg === "sub_cancel" && (
        <ReasonDialog title="Cancel subscription" confirmLabel="Cancel subscription" tone="danger" minLength={5}
          description="Stops renewal. Access continues until the current expiry date and then ends, with no grace period."
          successMessage="Subscription cancelled." onSubmit={status("cancel")} onDone={onChanged} onClose={close} />
      )}
      {dlg === "sub_terminate" && (
        <ReasonDialog title="Terminate subscription" confirmLabel="Terminate subscription" tone="danger" minLength={5} confirmPhrase="TERMINATE"
          description={<span className="text-danger-700">This ends the subscription immediately and revokes its licence. It cannot be reactivated; to restore access you would have to grant or issue a new subscription. Account data is kept.</span>}
          successMessage="Subscription terminated." onSubmit={status("terminate")} onDone={onChanged} onClose={close} />
      )}
      {dlg === "approve" && (
        <ReasonDialog title="Approve registration" confirmLabel="Approve" reasonRequired={false} reasonLabel="Note (optional)" minLength={0}
          description="The client's trial starts counting from now and the owner is emailed. Approval is recorded in the audit log."
          successMessage="Registration approved." onSubmit={(reason) => post(`${base}/approve`, { reason }, { admin: true })} onDone={onChanged} onClose={close} />
      )}
      {dlg === "reject" && (
        <ReasonDialog title="Reject registration" confirmLabel="Reject registration" tone="danger" minLength={5} reasonLabel="Reason (sent to the client)"
          reasonHint="This reason is included in the email to the account owner. At least 5 characters."
          description="The registration will not be approved and the owner is emailed."
          successMessage="Registration rejected." onSubmit={(reason) => post(`${base}/reject`, { reason }, { admin: true })} onDone={onChanged} onClose={close} />
      )}
      {dlg === "acct_suspend" && (
        <ReasonDialog title="Suspend account" confirmLabel="Suspend account" tone="danger" minLength={5} reasonLabel="Reason (shown to the client)"
          reasonHint="This reason is shown to the client and sent by email. At least 5 characters."
          description="Everyone in this business is blocked from the workspace until the account is reactivated. Data is kept."
          successMessage="Account suspended." onSubmit={(reason) => post(`${base}/suspend`, { reason }, { admin: true })} onDone={onChanged} onClose={close} />
      )}
      {dlg === "acct_reactivate" && (
        <ReasonDialog title="Reactivate account" confirmLabel="Reactivate account" reasonRequired={false} reasonLabel="Note (optional)" minLength={0}
          description="Restores access (subject to the subscription's own status). The owner is emailed."
          successMessage="Account reactivated." onSubmit={(reason) => post(`${base}/reactivate`, { reason }, { admin: true })} onDone={onChanged} onClose={close} />
      )}
      {dlg === "reset" && (
        <ConfirmActionDialog
          title="Send password-reset email" confirmLabel="Send email" successMessage="Password-reset email queued."
          body={<>
            <p>A single-use reset link will be emailed to <strong>{owner.email}</strong>.</p>
            <p className="mt-2">You will never see or set the password. The owner chooses a new one themselves and is signed out everywhere.</p>
          </>}
          request={() => post(`${base}/reset-password-email`, undefined, { admin: true })} onDone={onChanged} onClose={close}
        />
      )}
    </>
  );
}

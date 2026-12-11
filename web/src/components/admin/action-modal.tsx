"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Alert, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useRunner } from "./use-runner";

/**
 * Modal shell for every admin action: a <form> body (Enter submits), server error banner, Cancel + submit footer.
 * Dialogs are mounted only while open by their parent, so form state resets on every open.
 */
export function ActionModal({
  title, description, size = "md", confirmLabel, tone = "primary", busy, message, disabled, onSubmit, onClose, children, extraFooter,
}: {
  title: ReactNode; description?: ReactNode; size?: "sm" | "md" | "lg" | "xl"; confirmLabel: string; tone?: "primary" | "danger";
  busy: boolean; message: string | null; disabled?: boolean; onSubmit: () => void; onClose: () => void; children: ReactNode; extraFooter?: ReactNode;
}) {
  const formId = useId();
  const submit = (e: FormEvent) => { e.preventDefault(); if (!busy && !disabled) onSubmit(); };
  return (
    <Modal
      open onClose={onClose} title={title} description={description} size={size}
      footer={
        <>
          {extraFooter}
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form={formId} variant={tone === "danger" ? "danger" : "primary"} loading={busy} disabled={disabled}>{confirmLabel}</Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-4">
        {message && <Alert tone="danger">{message}</Alert>}
        {children}
      </form>
    </Modal>
  );
}

/**
 * Generic "do X with a mandatory reason" dialog (suspend, reactivate, cancel, terminate, approve/reject, licence actions…).
 * `onSubmit` performs the API call and may throw ApiError; on success we toast, call `onDone` and close.
 */
export function ReasonDialog({
  title, description, confirmLabel, tone = "primary", minLength = 10, reasonLabel = "Reason", reasonHint, reasonRequired = true,
  confirmPhrase, extra, successMessage, onSubmit, onDone, onClose,
}: {
  title: string; description?: ReactNode; confirmLabel: string; tone?: "primary" | "danger"; minLength?: number;
  reasonLabel?: string; reasonHint?: ReactNode; reasonRequired?: boolean;
  /** When set, the admin must type this phrase before the confirm button works (irreversible actions). */
  confirmPhrase?: string;
  extra?: ReactNode; successMessage: string;
  onSubmit: (reason: string) => Promise<unknown>; onDone?: () => void; onClose: () => void;
}) {
  const toast = useToast();
  const { busy, message, fields, run } = useRunner();
  const [reason, setReason] = useState("");
  const [phrase, setPhrase] = useState("");
  const [clientError, setClientError] = useState<string | undefined>();
  const phraseOk = !confirmPhrase || phrase.trim().toLowerCase() === confirmPhrase.trim().toLowerCase();

  async function submit() {
    const r = reason.trim();
    if (reasonRequired && r.length < minLength) {
      setClientError(`Enter a reason of at least ${minLength} characters.`);
      return;
    }
    setClientError(undefined);
    const res = await run(() => onSubmit(r));
    if (res.ok) {
      toast.success(successMessage);
      onDone?.();
      onClose();
    }
  }

  return (
    <ActionModal
      title={title} description={description} size="md" confirmLabel={confirmLabel} tone={tone} busy={busy} message={message}
      disabled={!phraseOk} onSubmit={() => void submit()} onClose={onClose}
    >
      {extra}
      <Textarea
        label={reasonLabel} required={reasonRequired} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus
        error={clientError ?? fields.reason}
        hint={reasonHint ?? (reasonRequired ? `Recorded in the audit log. At least ${minLength} characters.` : "Recorded in the audit log.")}
      />
      {confirmPhrase && (
        <Input
          label={<>Type <strong>{confirmPhrase}</strong> to confirm</>} value={phrase} onChange={(e) => setPhrase(e.target.value)}
          autoComplete="off" spellCheck={false}
        />
      )}
    </ActionModal>
  );
}

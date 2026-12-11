"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Modal, PageSpinner } from "@/components/ui/layout";
import { ApiError, useApi } from "@/lib/api";
import { signOut } from "@/lib/session";
import type { FieldValues, UseFormSetError, UseFormSetFocus } from "react-hook-form";
import { showApiError } from "../form-errors";
import type { Reference, WizardStepKey } from "./types";
import type { StepIssues } from "./use-onboarding";

/** Reference lists (states, industries, GST registration types, …). Cached by SWR across steps. */
export function useReference() {
  const r = useApi<Reference>("/public/reference", { swr: { revalidateOnFocus: false, dedupingInterval: 600_000 } });
  return { reference: r.data, error: r.error, isLoading: r.isLoading, retry: () => void r.mutate() };
}

export function ReferenceGate({ children }: { children: (ref: Reference) => ReactNode }) {
  const { reference, error, isLoading, retry } = useReference();
  if (reference) return <>{children(reference)}</>;
  if (error) {
    return (
      <Alert tone="danger" title="We could not load the lists for this step" actions={<Button size="sm" variant="secondary" onClick={retry}>Try again</Button>}>
        Check your connection and try again. Your progress so far is saved.
      </Alert>
    );
  }
  return <PageSpinner label={isLoading ? "Loading…" : "Loading the form…"} />;
}

export function StepHeading({ title, description, focus = true }: { title: string; description?: ReactNode; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <div className="mb-6">
      <h2 ref={ref} tabIndex={-1} className="text-xl font-semibold text-ink outline-none sm:text-2xl">{title}</h2>
      {description && <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p>}
    </div>
  );
}

/** A titled group of related inputs. */
export function Section({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={clsx("min-w-0 border-0 p-0", className)}>
      <legend className="mb-1 text-sm font-semibold text-ink">{title}</legend>
      {description && <p className="mb-3 text-xs text-muted">{description}</p>}
      <div className={clsx("grid gap-4 sm:grid-cols-2", !description && "mt-3")}>{children}</div>
    </fieldset>
  );
}

/** Explains that progress is stored on the server; offers to sign out so the user can return later. */
export function SaveForLater() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Save and continue later</Button>
      <Modal
        open={open} onClose={() => setOpen(false)} title="Your progress is saved" size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Keep going</Button>
            <Button loading={busy} onClick={() => { setBusy(true); void signOut(); }}>Sign out for now</Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-soft">
          <p>Each step you complete is saved on our server, so you can close this page and carry on later from the step you reached.</p>
          <p>What you have typed on this screen is saved when you press <strong>Continue</strong>.</p>
          <p>To return, sign in with the same email and password and you will land back here.</p>
        </div>
      </Modal>
    </>
  );
}

export function StepFooter({
  onBack, submitLabel = "Continue", saving, saveLater = true, disabled,
}: { onBack?: () => void; submitLabel?: string; saving?: boolean; saveLater?: boolean; disabled?: boolean }) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-3 border-t border-line-soft pt-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        {onBack && <Button variant="secondary" onClick={onBack} disabled={saving}>Back</Button>}
        {saveLater && <SaveForLater />}
      </div>
      <Button type="submit" size="lg" loading={saving} disabled={disabled} className="sm:min-w-40">{submitLabel}</Button>
    </div>
  );
}

/** Banner for messages the server attached to a step (or a failed save). */
export function StepAlert({ message, fields }: { message?: string | null; fields?: Record<string, string> }) {
  const extra = fields ? Object.values(fields) : [];
  if (!message && extra.length === 0) return null;
  return (
    <div className="mb-5" aria-live="assertive">
      <Alert tone="danger">
        {message && <p>{message}</p>}
        {extra.length > 0 && !message && (
          <ul className="list-disc pl-5">{extra.map((m, i) => <li key={i}>{m}</li>)}</ul>
        )}
      </Alert>
    </div>
  );
}

export const isBlank = (v: string | undefined | null) => !v || v.trim() === "";

/**
 * When the server sent the user back to a step (e.g. `onboarding_invalid`), attach its messages to the matching inputs
 * as soon as the step mounts. Returns any message that has no input to sit under.
 */
export function useServerIssues<T extends FieldValues>(
  issues: StepIssues | null, step: WizardStepKey, form: { setError: UseFormSetError<T>; setFocus: UseFormSetFocus<T> }, known: readonly string[],
): string | null {
  const [message, setMessage] = useState<string | null>(null);
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || !issues || issues.step !== step) return;
    applied.current = true;
    const rest = showApiError(new ApiError(422, "validation_error", issues.message ?? "", issues.fields), form, known);
    setMessage(rest ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issues, step]);
  return message;
}

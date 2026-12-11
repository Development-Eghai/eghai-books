"use client";

import { useEffect, useMemo, useState } from "react";
import { ApiError, post } from "@/lib/api";
import type { DocDirection, DocumentInput, DocumentPreview } from "@/lib/books/types";
import { useDebounced } from "@/components/ui/layout";
import { DOC_CONFIG, NOTE_CONFIG, type NoteKind } from "./config";
import { mapErrors, mapNoteErrors, NO_ERRORS, type MappedErrors } from "./formModel";

interface Settled { body: string; data?: DocumentPreview; error?: ApiError }

export interface PreviewState {
  /** No party / date / line yet: nothing to ask the server. */
  idle: boolean;
  /** The figures on screen belong to an older version of the form (typing, or a request in flight). */
  stale: boolean;
  data: DocumentPreview | undefined;
  /** The server's figures per line, keyed by LineState.key (only while the answer still lines up with the form's lines). */
  figures: Record<string, DocumentPreview["lines"][number]>;
  /** Validation problems from the server, already mapped onto form fields and lines. */
  errors: MappedErrors;
  /** A failure that is not a validation problem (network, licence, permission). */
  failure: ApiError | undefined;
}

/**
 * Live totals. The form is sent to `<api>/preview` 400 ms after the user stops typing and the server's answer is shown as-is.
 * The browser never computes tax. A request that is overtaken by newer input is aborted.
 * With `kind` the figures come from the credit / debit note preview endpoint instead.
 */
export function usePreview(direction: DocDirection, body: DocumentInput | null, lineKeys: string[], kind?: NoteKind, apiPath?: string): PreviewState {
  const path = `${apiPath ?? (kind ? NOTE_CONFIG[kind] : DOC_CONFIG[direction]).apiPath}/preview`;
  const json = body ? JSON.stringify(body) : null;
  const settledJson = useDebounced(json, 400);
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (!settledJson) return;
    const ac = new AbortController();
    post<DocumentPreview>(path, JSON.parse(settledJson) as DocumentInput, { signal: ac.signal })
      .then((data) => setSettled({ body: settledJson, data }))
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        setSettled({ body: settledJson, error: e instanceof ApiError ? e : new ApiError(0, "error", "Something went wrong. Please try again.") });
      });
    return () => ac.abort();
  }, [settledJson, path]);

  const keysJson = JSON.stringify(lineKeys);
  const errors = useMemo(() => {
    if (!settled?.error || settled.error.status !== 422) return NO_ERRORS;
    return (kind ? mapNoteErrors : mapErrors)(settled.error.fields, JSON.parse(keysJson) as string[]);
  }, [settled, keysJson, kind]);

  if (json === null) return { idle: true, stale: false, data: undefined, figures: {}, errors: NO_ERRORS, failure: undefined };
  const failure = settled?.error && settled.error.status !== 422 ? settled.error : undefined;
  const figures: PreviewState["figures"] = {};
  const answered = settled?.data?.lines;
  if (answered && answered.length === lineKeys.length) lineKeys.forEach((k, i) => { figures[k] = answered[i]; });
  return { idle: false, stale: settled?.body !== json, data: settled?.data, figures, errors, failure };
}

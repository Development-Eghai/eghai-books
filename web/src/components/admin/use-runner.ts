"use client";

import { useCallback, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api";
import { useAdmin, adminCan } from "@/lib/session";

export type RunResult<T> = { ok: true; value: T } | { ok: false };

/**
 * Runs an async admin action with busy/error state. Errors keep the server's `message` and per-field `fields`
 * so dialogs can show them next to inputs (never raw exception text).
 */
export function useRunner() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [generic, setGeneric] = useState<string | null>(null);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<RunResult<T>> => {
    setBusy(true);
    setError(null);
    setGeneric(null);
    try {
      return { ok: true, value: await fn() };
    } catch (e) {
      if (e instanceof ApiError) setError(e);
      else setGeneric(errorMessage(e));
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }, []);

  const reset = useCallback(() => { setError(null); setGeneric(null); }, []);
  const fields: Record<string, string> = error?.fields ?? {};
  const message = error ? error.message : generic;
  return { busy, error, message, fields, run, reset };
}

/** Cosmetic permission checks (the server enforces everything). */
export function useAdminPerms() {
  const { admin, isLoading } = useAdmin();
  const can = useCallback((needed: string) => adminCan(admin?.permissions, needed), [admin]);
  return { admin, can, isLoading };
}

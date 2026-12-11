"use client";

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { mutate as globalMutate } from "swr";
import { can as canDo } from "@/lib/session";
import type { UserInfo, Workspace } from "@/lib/types";

interface WorkspaceValue {
  /** The active workspace (the shell only renders pages once one is selected). */
  ws: Workspace;
  user: UserInfo;
  /** Re-fetch `/auth/me` (workspace, licence, usage). */
  refresh: () => Promise<unknown>;
  /** Cosmetic permission check (the server enforces everything). */
  can: (permission: string) => boolean;
  /** True when the licence allows changes (access === "full"). */
  writable: boolean;
  /** Permission AND writable licence: use to enable edit controls. */
  canEdit: (permission: string) => boolean;
}

const Ctx = createContext<WorkspaceValue | null>(null);

export function WorkspaceProvider({
  ws, user, refresh, children,
}: { ws: Workspace; user: UserInfo; refresh: () => Promise<unknown>; children: ReactNode }) {
  const can = useCallback((p: string) => canDo(ws.permissions, p), [ws.permissions]);
  const writable = ws.license.access === "full";
  const value = useMemo<WorkspaceValue>(
    () => ({ ws, user, refresh, can, writable, canEdit: (p) => writable && can(p) }),
    [ws, user, refresh, can, writable],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace must be used inside the app shell");
  return v;
}

/** After switching business/company/branch every cached response may belong to another scope: clear and refetch. */
export function resetAllData() {
  return globalMutate(() => true, undefined, { revalidate: true });
}

/** Revalidate cached `/app/...` responses whose path contains `fragment` (e.g. "/app/dashboard"). */
export function invalidate(...fragments: string[]) {
  return globalMutate(
    (key) => Array.isArray(key) && typeof key[0] === "string" && fragments.some((f) => (key[0] as string).includes(f)),
  );
}

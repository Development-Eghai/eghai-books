"use client";

import { mutate as globalMutate } from "swr";
import { rememberBrand } from "./brandCache";
import { useApi, post } from "./api";
import type { AdminInfo, Me } from "./types";

/** The signed-in client user, their onboarding state and active workspace (company, role, licence). */
export function useMe() {
  const r = useApi<Me>("/auth/me");
  return { me: r.data, error: r.error, isLoading: r.isLoading, mutate: r.mutate, unauthenticated: r.error?.status === 401 };
}

export function useAdmin() {
  const r = useApi<{ admin: AdminInfo }>("/admin/auth/me", { admin: true });
  return { admin: r.data?.admin, error: r.error, isLoading: r.isLoading, mutate: r.mutate, unauthenticated: r.error?.status === 401 };
}

/** UI-only gating. The server enforces every permission; hiding a button is a convenience, never security. */
export function can(permissions: string[] | undefined, needed: string): boolean {
  if (!permissions) return false;
  if (permissions.includes("*") || permissions.includes(needed)) return true;
  return permissions.includes(needed.split(":")[0] + ":manage");
}

export function adminCan(permissions: string[] | undefined, needed: string): boolean {
  return !!permissions && (permissions.includes("*") || permissions.includes(needed));
}

/** Drop every cached API response (call after sign-in/out or switching business). */
export function clearApiCache() {
  return globalMutate(() => true, undefined, { revalidate: false });
}

export async function signOut() {
  rememberBrand(null);
  try {
    await post("/auth/logout");
  } finally {
    await clearApiCache();
    window.location.href = "/login";
  }
}

export async function adminSignOut() {
  try {
    await post("/admin/auth/logout", undefined, { admin: true });
  } finally {
    await clearApiCache();
    window.location.href = "/admin/login";
  }
}

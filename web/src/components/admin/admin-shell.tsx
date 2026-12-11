"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LogOut, Menu, ShieldAlert, X } from "lucide-react";
import { adminSignOut } from "@/lib/session";
import type { AdminInfo } from "@/lib/types";
import { Sidebar } from "./sidebar";

/** The gated console frame: dark sidebar, top bar with the signed-in admin, permanent ADMIN badge. */
export function AdminShell({ admin, children }: { admin: AdminInfo; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const pathname = usePathname();

  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <div className="min-h-screen bg-canvas">
      {/* desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar permissions={admin.permissions} />
      </aside>

      {/* tablet / phone drawer */}
      {drawer && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Admin navigation">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-64 max-w-[85vw] shadow-xl">
            <Sidebar permissions={admin.permissions} onNavigate={() => setDrawer(false)} />
            <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="absolute right-2 top-2 rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div className="lg:pl-60">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-white px-4 sm:px-6">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="-ml-1 rounded p-2 text-ink-soft hover:bg-canvas lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <span className="rounded bg-ink px-2 py-0.5 text-[11px] font-bold uppercase tracking-widest text-white" title="You are in the eGhai Books Admin console, not the client app">Admin</span>
          <span className="hidden text-sm text-muted sm:inline">eGhai Books Admin console</span>
          <div className="ml-auto flex items-center gap-3">
            {!admin.totp_enabled && (
              <Link href="/admin/setup-2fa" className="hidden items-center gap-1 rounded-md bg-warn-50 px-2 py-1 text-xs font-medium text-warn-600 ring-1 ring-inset ring-[#f2dcae] hover:bg-[#fdf1d3] md:inline-flex">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Turn on 2-step sign-in
              </Link>
            )}
            <div className="text-right leading-tight">
              <p className="max-w-[10rem] truncate text-sm font-medium text-ink sm:max-w-[16rem]">{admin.full_name}</p>
              <p className="text-xs text-muted">{admin.role_label}</p>
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => { setSigningOut(true); void adminSignOut(); }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium text-ink-soft hover:bg-canvas disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">{children}</main>

        <footer className="no-print border-t border-line px-4 py-4 text-xs text-muted sm:px-6">
          <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-2">
            <span>eGhai Books Admin · Internal use only · Every action is recorded in the audit log.</span>
            <Link href="/" className="hover:text-ink hover:underline">Public site</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}

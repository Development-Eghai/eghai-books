"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SWRConfig } from "swr";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { useMe } from "@/lib/session";
import { recallBrand, rememberBrand } from "@/lib/brandCache";
import { logoUrl, type Workspace } from "@/lib/types";
import { AccessRestricted, ALWAYS_REACHABLE } from "./AccessRestricted";
import { BusinessPicker } from "./BusinessPicker";
import { CommandPalette } from "./CommandPalette";
import { friendlyError } from "./errors";
import { LicenseBanner } from "./LicenseBanner";
import { MobileDrawer, Sidebar, useSidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import type { InactiveWorkspace } from "./types";
import { WorkspaceProvider } from "./workspace";

function loginUrl() {
  return "/login?next=" + encodeURIComponent(window.location.pathname + window.location.search);
}

function FullScreen({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas px-4">
      {children}
    </main>
  );
}

const noSubscribe = () => () => {};

/** Loading screen: the client's own logo and name (remembered from the last visit), else just a spinner. */
function Preloader({ label }: { label: string }) {
  const raw = useSyncExternalStore(noSubscribe, () => localStorage.getItem("eghai.brand"), () => null);
  const brand = useMemo(() => (raw ? recallBrand() : null), [raw]);
  const [broken, setBroken] = useState(false);
  if (!brand) return <FullScreen><PageSpinner label={label} /></FullScreen>;
  const src = logoUrl(brand);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas px-4 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- private image served by our own API (cookie auth) */}
      {src && !broken && <img src={src} alt={`${brand.name} logo`} onError={() => setBroken(true)} className="h-24 w-auto max-w-[min(20rem,80vw)] animate-pulse object-contain" />}
      <p className="font-display text-xl font-semibold text-ink">{brand.name}</p>
      <PageSpinner label={label} />
    </main>
  );
}

/** True when the keyboard event target is somewhere the user is typing. */
function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * Gate + frame for every /app page. Nothing protected is rendered until `/auth/me` resolves:
 *   401 -> /login?next=...   unverified or no workspace -> /register   no business selected -> picker
 * The API remains the real gatekeeper; this only decides what to show.
 */
function Gate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { me, error, isLoading, unauthenticated, mutate } = useMe();
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const side = useSidebar();
  const closeNav = useCallback(() => setNavOpen(false), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  const redirect: "login" | "register" | null = unauthenticated
    ? "login"
    : me && (!me.user.email_verified || !me.workspace) ? "register" : null;

  useEffect(() => {
    if (redirect === "login") router.replace(loginUrl());
    else if (redirect === "register") router.replace("/register");
  }, [redirect, router]);

  // Ctrl/Cmd+K anywhere, "/" when not typing
  const ready = !!me?.workspace && (me.workspace as Workspace | InactiveWorkspace).active != null;
  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready]);

  // remember the business's logo + name so the next loading screen can show them
  const activeWs = ready ? (me!.workspace as Workspace) : null;
  const brandName = activeWs ? (activeWs.company?.name ?? activeWs.tenant.name) : null;
  const brandLogo = activeWs?.company?.logo_version ?? null;
  useEffect(() => { if (brandName) rememberBrand({ name: brandName, logo_version: brandLogo }); }, [brandName, brandLogo]);

  if (redirect) return <FullScreen><PageSpinner label={redirect === "login" ? "Taking you to sign in…" : "Taking you to set up your business…"} /></FullScreen>;

  if (!me) {
    if (error) {
      const f = friendlyError(error);
      return (
        <FullScreen>
          <div className="w-full max-w-md">
            <Alert tone={f.tone} title="We couldn't load your workspace" actions={<Button size="sm" variant="secondary" onClick={() => void mutate()}>Try again</Button>}>{f.message}</Alert>
          </div>
        </FullScreen>
      );
    }
    return <Preloader label={isLoading ? "Loading your workspace…" : "Loading…"} />;
  }

  const raw = me.workspace as Workspace | InactiveWorkspace;
  if (raw.active == null) return <BusinessPicker tenants={raw.tenants} />;
  const ws = raw as Workspace;

  const blocked = ws.license.access === "blocked" && !ALWAYS_REACHABLE.some((p) => pathname === p || pathname.startsWith(p + "/"));

  return (
    <WorkspaceProvider ws={ws} user={me.user} refresh={() => mutate()}>
      <div className="min-h-screen bg-canvas print:min-h-0 print:bg-white">
        <a href="#main" className="sr-only z-50 rounded bg-white px-3 py-2 text-sm font-medium text-brand-700 shadow focus:not-sr-only focus:fixed focus:left-3 focus:top-3 print:hidden">Skip to content</a>
        <Sidebar collapsed={side.collapsed} onToggle={side.toggle} />
        <MobileDrawer open={navOpen} onClose={closeNav} />
        <div className={`${side.collapsed ? "lg:pl-16" : "lg:pl-64"} transition-[padding] duration-200 print:pl-0`}>
          <Topbar onOpenNav={() => setNavOpen(true)} onOpenSearch={() => setPaletteOpen(true)} />
          <LicenseBanner />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-3 py-5 outline-none sm:px-6 sm:py-6 print:m-0 print:max-w-none print:p-0">
            {blocked ? <AccessRestricted /> : children}
          </main>
        </div>
        <CommandPalette open={paletteOpen} onClose={closePalette} />
      </div>
    </WorkspaceProvider>
  );
}

/** Session expiry mid-use: any fetch answered with 401 sends the user to sign in (once), then back to where they were. */
function SessionWatcher({ children }: { children: ReactNode }) {
  const done = useRef(false);
  return (
    <SWRConfig
      value={{
        onError: (err: unknown, key: string) => {
          // `/auth/me` is handled by the gate itself (router.replace); this catches every other call.
          if (String(key).includes("/auth/me")) return;
          if (err instanceof ApiError && err.status === 401 && !done.current) {
            done.current = true;
            window.location.assign(loginUrl());
          }
        },
      }}
    >
      {children}
    </SWRConfig>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return <SessionWatcher><Gate>{children}</Gate></SessionWatcher>;
}

"use client";

import { PageHelpButton } from "./Help";
import { logoUrl } from "@/lib/types";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, GitBranch, Landmark, LogOut, Menu as MenuIcon, Search, ShieldCheck, LifeBuoy, CreditCard } from "lucide-react";
import { Spinner } from "@/components/ui/button";
import { Badge } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { post } from "@/lib/api";
import { signOut } from "@/lib/session";
import { useReportError } from "./errors";
import { Menu, MenuHeading, MenuItem, MenuSeparator } from "./Menu";
import { resetAllData, useWorkspace } from "./workspace";

interface SwitchBody { tenant_id?: string; company_id?: string; branch_id?: string }

function Chip({ icon, children, title }: { icon: React.ReactNode; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-flex max-w-[11rem] items-center gap-1.5 px-2 py-1.5 text-sm text-ink-soft sm:max-w-[14rem]">
      <span className="shrink-0 text-muted">{icon}</span><span className="truncate">{children}</span>
    </span>
  );
}

const trigger = "max-w-[11rem] px-2 py-1.5 text-ink sm:max-w-[14rem]";

function Switchers() {
  const { ws } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const report = useReportError();
  const [busy, setBusy] = useState(false);

  async function go(body: SwitchBody, message: string, home = false) {
    setBusy(true);
    try {
      await post("/app/switch", body);
      await resetAllData();
      toast.success(message);
      if (home) router.push("/app");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  const company = ws.company;
  const activeBranch = ws.branches.find((b) => b.active);
  const companyId = company?.id;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 divide-x divide-line-soft" role="group" aria-label="Business, company and branch">
      {ws.tenants.length > 1 && (
        <div className="pr-1">
          <Menu label={`Business: ${ws.tenant.name}. Switch business`} triggerClassName={trigger} width="w-72"
            trigger={<><Landmark size={15} className="shrink-0 text-muted" aria-hidden /><span className="truncate font-medium">{ws.tenant.name}</span></>}>
            <MenuHeading>Switch business</MenuHeading>
            {ws.tenants.map((t) => (
              <MenuItem key={t.id} checked={t.id === ws.tenant.id} disabled={!t.active && t.id !== ws.tenant.id}
                onSelect={() => { if (t.id !== ws.tenant.id) void go({ tenant_id: t.id }, `Switched to ${t.name}`, true); }}>
                <span className="min-w-0">
                  <span className="block truncate">{t.name}</span>
                  <span className="block text-xs text-muted">{t.client_code} · {t.role}{!t.active && " · not active"}</span>
                </span>
              </MenuItem>
            ))}
          </Menu>
        </div>
      )}

      {company && (
        <div className="px-1">
          {ws.companies.length > 1 ? (
            <Menu label={`Company: ${company.name}. Switch company`} triggerClassName={trigger} width="w-72"
              trigger={<><CompanyMark company={company} /><span className="truncate font-medium">{company.name}</span></>}>
              <MenuHeading>Switch company</MenuHeading>
              {ws.companies.map((c) => (
                <MenuItem key={c.id} checked={c.id === company.id}
                  onSelect={() => { if (c.id !== company.id) void go({ company_id: c.id }, `Switched to ${c.name}`); }}>
                  <span className="min-w-0">
                    <span className="block truncate">{c.name}</span>
                    <span className="block text-xs text-muted">{[c.city, c.is_primary && "Primary"].filter(Boolean).join(" · ") || "Company"}</span>
                  </span>
                </MenuItem>
              ))}
            </Menu>
          ) : (
            <Chip icon={<CompanyMark company={company} />} title="Company"><span className="font-medium">{company.name}</span></Chip>
          )}
        </div>
      )}

      {company && ws.branches.length > 0 && (
        <div className="pl-1">
          {ws.branches.length > 1 ? (
            <Menu label={`Branch: ${activeBranch?.name ?? "All branches"}. Switch branch`} triggerClassName={trigger}
              trigger={<><GitBranch size={15} className="shrink-0 text-muted" aria-hidden /><span className="truncate">{activeBranch?.name ?? "All branches"}</span></>}>
              <MenuHeading>Switch branch</MenuHeading>
              <MenuItem checked={!activeBranch} onSelect={() => { if (activeBranch && companyId) void go({ company_id: companyId }, "Showing all branches"); }}>All branches</MenuItem>
              {ws.branches.map((b) => (
                <MenuItem key={b.id} checked={b.active} onSelect={() => { if (!b.active) void go({ branch_id: b.id }, `Switched to ${b.name}`); }}>
                  <span className="min-w-0">
                    <span className="block truncate">{b.name}</span>
                    {(b.code || b.is_head_office) && <span className="block text-xs text-muted">{[b.code, b.is_head_office && "Head office"].filter(Boolean).join(" · ")}</span>}
                  </span>
                </MenuItem>
              ))}
            </Menu>
          ) : (
            <Chip icon={<GitBranch size={15} aria-hidden />} title="Branch">{ws.branches[0].name}</Chip>
          )}
        </div>
      )}
      {busy && <span className="pl-2" role="status" aria-label="Switching"><Spinner className="h-4 w-4 text-brand-600" /></span>}
    </div>
  );
}

function initials(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "?") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

function UserMenu() {
  const { user, ws, can } = useWorkspace();
  return (
    <Menu
      label="Account menu" align="right" width="w-72" chevron={false} triggerClassName="p-1 sm:pr-2"
      trigger={
        <>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white" aria-hidden>{initials(user.full_name)}</span>
          <span className="hidden max-w-[10rem] truncate text-sm font-medium text-ink md:inline">{user.full_name}</span>
        </>
      }
    >
      <div className="border-b border-line-soft px-3 py-2.5">
        <p className="truncate text-sm font-semibold text-ink">{user.full_name}</p>
        <p className="truncate text-xs text-muted">{user.email}</p>
        <div className="mt-1.5"><Badge tone="brand">{ws.role.label}</Badge></div>
      </div>
      <MenuItem href="/app/settings/security"><ShieldCheck size={15} className="text-muted" aria-hidden /> Security &amp; password</MenuItem>
      {can("subscription:view") && <MenuItem href="/app/settings/subscription"><CreditCard size={15} className="text-muted" aria-hidden /> Subscription</MenuItem>}
      <MenuItem href="/app/support"><LifeBuoy size={15} className="text-muted" aria-hidden /> Support</MenuItem>
      <MenuSeparator />
      <MenuItem danger onSelect={() => { void signOut(); }}><LogOut size={15} aria-hidden /> Sign out</MenuItem>
    </Menu>
  );
}

export function Topbar({ onOpenNav, onOpenSearch }: { onOpenNav: () => void; onOpenSearch: () => void }) {
  return (
    <header className="no-print sticky top-0 z-20 border-b border-line bg-white">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 sm:px-5 lg:min-h-16 lg:flex-nowrap">
        <button type="button" onClick={onOpenNav} aria-label="Open navigation" className="rounded-md p-2 text-ink-soft hover:bg-canvas lg:hidden">
          <MenuIcon size={20} aria-hidden />
        </button>

        <div className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:flex-1"><Switchers /></div>

        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <PageHelpButton />
          <button
            type="button" onClick={onOpenSearch} aria-label="Search customers, items, invoices and pages (Ctrl+K)"
            className="flex h-9 items-center gap-2 rounded-md border border-line bg-canvas/60 px-2.5 text-sm text-muted transition-colors hover:border-brand-300 hover:bg-white sm:w-56 lg:w-72"
          >
            <Search size={16} aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">Search anything…</span>
            <kbd className="hidden rounded border border-line bg-white px-1.5 py-0.5 font-sans text-[11px] text-muted sm:inline">Ctrl K</kbd>
          </button>
          <UserMenu />
        </div>
      </div>
    </header>
  );
}


/** The business's own logo (from Settings → Business profile), or a building icon when it has none. */
function CompanyMark({ company }: { company: { name: string; logo_version?: string | null } }) {
  const src = logoUrl(company);
  // eslint-disable-next-line @next/next/no-img-element -- a small private image served by our own API (cookie auth)
  return src ? <img src={src} alt="" className="h-6 w-auto max-w-[4.5rem] shrink-0 rounded-sm object-contain" />
    : <Building2 size={15} className="shrink-0 text-muted" aria-hidden />;
}

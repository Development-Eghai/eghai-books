"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { KeyRound, Layers, LayoutDashboard, ScrollText, Settings, UserCog, Users, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { adminCan } from "@/lib/session";

interface NavItem { href: string; label: string; icon: LucideIcon; perm?: string }

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/clients", label: "Clients", icon: Users, perm: "clients.read" },
  { href: "/admin/plans", label: "Subscriptions & Plans", icon: Layers, perm: "plans.read" },
  { href: "/admin/licenses", label: "Licences", icon: KeyRound, perm: "licenses.read" },
  { href: "/admin/audit", label: "Audit Log", icon: ScrollText, perm: "audit.read" },
  { href: "/admin/staff", label: "Staff", icon: UserCog, perm: "admins.manage" },
  { href: "/admin/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
];

export function Sidebar({ permissions, onNavigate }: { permissions: string[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = NAV.filter((i) => !i.perm || adminCan(permissions, i.perm));
  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(href + "/"));

  return (
    <div className="flex h-full flex-col bg-[#161c22] text-slate-300">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="inline-flex rounded-md bg-white px-2.5 py-1.5">
          <Logo href={null} product={false} height={54} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="font-display text-sm font-semibold tracking-tight text-white">eGhai Books Admin</span>
          <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white" title="Internal administration console">Admin</span>
        </div>
      </div>

      <nav aria-label="Admin navigation" className="flex-1 overflow-y-auto px-2 py-3">
        <ul className="space-y-0.5">
          {items.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "group flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm transition-colors",
                    active ? "border-brand-400 bg-white/10 font-medium text-white" : "border-transparent text-slate-300 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <Icon className={clsx("h-4 w-4 shrink-0", active ? "text-brand-300" : "text-slate-400 group-hover:text-slate-200")} aria-hidden="true" />
                  <span className="flex-1 truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-white/10 px-4 py-3 text-xs text-slate-400">
        <p>Internal use only. Actions here are audited.</p>
        <Link href="/" className="mt-1.5 inline-block text-slate-300 underline-offset-2 hover:text-white hover:underline">Public site</Link>
      </div>
    </div>
  );
}

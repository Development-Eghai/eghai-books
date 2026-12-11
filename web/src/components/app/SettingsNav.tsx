"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, isItemActive } from "./modules";
import { useWorkspace } from "./workspace";

/** Horizontal sub-navigation shown on every Settings page (also the quickest way around on phones). */
export function SettingsNav() {
  const pathname = usePathname();
  const { can } = useWorkspace();
  const items = (NAV_GROUPS.find((g) => g.key === "settings")?.items ?? []).filter((i) => i.key !== "support" && (!i.permission || can(i.permission)));
  return (
    <nav aria-label="Settings" className="-mx-3 mb-5 overflow-x-auto px-3 sm:mx-0 sm:px-0">
      <ul className="flex gap-1 border-b border-line">
        {items.map((it) => {
          const active = isItemActive(it, pathname);
          return (
            <li key={it.key}>
              <Link
                href={it.href} aria-current={active ? "page" : undefined}
                className={clsx(
                  "-mb-px block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                  active ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink",
                )}
              >
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

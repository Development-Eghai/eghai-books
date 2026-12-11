"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "./section";
import { NAV_LINKS } from "./nav";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Sticky site header with an accessible disclosure menu on small screens. */
export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close the menu after navigating.
  useEffect(() => setOpen(false), [pathname]);

  // Escape closes the menu and returns focus to the toggle button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <Container className="flex h-20 items-center justify-between gap-4">
        <Logo height={66} />

        <nav aria-label="Primary" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV_LINKS.map((l) => {
              const active = isActive(pathname, l.href);
              return (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-canvas hover:text-ink",
                      active ? "text-brand-700" : "text-ink-soft",
                    )}
                  >
                    {l.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          {/* Wrapper hides the pair on phones; the same links live in the mobile menu. */}
          <div className="hidden items-center gap-2 sm:flex">
            <ButtonLink href="/login" variant="ghost">Login</ButtonLink>
            <ButtonLink href="/register">Start Free Trial</ButtonLink>
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-ink-soft hover:bg-canvas lg:hidden"
          >
            {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </Container>

      <div id="mobile-nav" hidden={!open} className="border-t border-line bg-white lg:hidden">
        <Container className="py-3">
          <nav aria-label="Mobile">
            <ul className="space-y-1">
              {NAV_LINKS.map((l) => {
                const active = isActive(pathname, l.href);
                return (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      aria-current={active ? "page" : undefined}
                      className={clsx(
                        "block rounded-md px-3 py-2.5 text-base font-medium hover:bg-canvas",
                        active ? "bg-brand-50 text-brand-700" : "text-ink-soft",
                      )}
                    >
                      {l.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="mt-3 flex flex-col gap-2 border-t border-line-soft pt-3 sm:flex-row">
            <ButtonLink href="/register" size="lg" className="flex-1">Start Free Trial</ButtonLink>
            <ButtonLink href="/login" size="lg" variant="secondary" className="flex-1">Login</ButtonLink>
          </div>
        </Container>
      </div>
    </header>
  );
}

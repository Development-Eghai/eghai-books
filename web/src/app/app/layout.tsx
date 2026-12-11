import type { Metadata } from "next";
import { AppShell } from "@/components/app/AppShell";

// The signed-in product is private: keep it out of search indexes and give every page a consistent title.
export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s | eGhai Books" },
  robots: { index: false, follow: false },
};

/** Server layout that mounts the client-side gate + shell (see components/app/AppShell.tsx). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}

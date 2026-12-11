import type { Metadata } from "next";
import type { ReactNode } from "react";

// Passthrough only: pre-auth pages (login, reset…) render bare; the gated shell lives in the (console) route group.
export const metadata: Metadata = {
  title: { default: "eGhai Books Admin", template: "%s | eGhai Books Admin" },
  description: "Internal administration console for eGhai Books.",
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

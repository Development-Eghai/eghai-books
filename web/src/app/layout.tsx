import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/montserrat";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://books.eghai.in"),
  title: { default: "eGhai Books — Complete Business Accounting. One Simple Platform.", template: "%s | eGhai Books" },
  description:
    "Cloud accounting, GST and billing software for Indian businesses.",
  applicationName: "eGhai Books",
  icons: { icon: "/brand/eghai-logo.png" },
};

export const viewport: Viewport = { themeColor: "#287848", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";

/** Shared chrome for sign-in, registration and account-recovery pages. Each page renders its own card (width varies). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Logo height={76} />
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-brand-700">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to website
          </Link>
        </div>
      </header>
      <main id="main" className="flex flex-1 flex-col items-center px-4 py-8 sm:py-12">{children}</main>
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-6 gap-y-1 px-4 py-4 text-xs text-muted">
          <span>eGhai Books</span>
          <Link href="/terms" className="hover:text-ink hover:underline">Terms</Link>
          <Link href="/privacy" className="hover:text-ink hover:underline">Privacy</Link>
        </div>
      </footer>
    </div>
  );
}

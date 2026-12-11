import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";

/** Frame for the pre-auth admin pages (login, forgot/reset password, 2-step setup). Deliberately unlike the client app. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#161c22] px-4 py-8">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="rounded-lg bg-white px-3.5 py-2">
            <Logo href={null} product={false} height={76} />
          </div>
          <div className="mt-4 flex items-center gap-2">
            <span className="font-display text-lg font-semibold tracking-tight text-white">eGhai Books Admin</span>
            <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white">Admin</span>
          </div>
          <p className="mt-1 text-xs text-slate-400">For eGhai staff only</p>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-[var(--shadow-pop)] sm:p-7">
          <h1 className="text-xl font-semibold text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-slate-300">{footer}</div>}
      </div>
      <p className="mt-6 text-center text-xs text-slate-500">
        Internal administration console. Activity is recorded. <Link href="/" className="underline-offset-2 hover:text-slate-300 hover:underline">Public site</Link>
      </p>
    </div>
  );
}

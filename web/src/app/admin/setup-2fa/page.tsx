"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { Alert, PageSpinner } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ApiError, errorMessage, post } from "@/lib/api";
import { adminSignOut, useAdmin } from "@/lib/session";
import { AuthShell } from "@/components/admin/auth-shell";
import { groupBy4 } from "@/components/admin/helpers";

interface Setup { secret: string; otpauth_uri: string }

export default function AdminSetup2faPage() {
  const router = useRouter();
  const { admin, isLoading, unauthenticated, mutate } = useAdmin();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | undefined>();
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (unauthenticated) router.replace("/admin/login?next=/admin/setup-2fa");
  }, [unauthenticated, router]);

  if (isLoading || unauthenticated || !admin) {
    return <div className="min-h-screen bg-[#161c22] pt-24"><PageSpinner label="Checking your admin session…" /></div>;
  }

  async function start() {
    setStarting(true);
    setError(null);
    try {
      setSetup(await post<Setup>("/admin/auth/2fa/setup", undefined, { admin: true }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setStarting(false);
    }
  }

  async function copySecret() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copying was blocked by your browser. Select the key above and copy it manually.");
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const c = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(c)) { setCodeError("Enter the 6-digit code shown in your authenticator app."); return; }
    setConfirming(true);
    setCodeError(undefined);
    setError(null);
    try {
      await post("/admin/auth/2fa/enable", { code: c }, { admin: true });
      await mutate();
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields.code) setCodeError(err.fields.code);
      else setError(errorMessage(err));
    } finally {
      setConfirming(false);
    }
  }

  const signOutLink = (
    <button type="button" onClick={() => void adminSignOut()} className="underline-offset-2 hover:text-white hover:underline">Sign out</button>
  );

  if (done) {
    return (
      <AuthShell title="Two-step sign-in is on" footer={signOutLink}>
        <Alert tone="success" title="Setup complete">From now on you will enter a code from your authenticator app each time you sign in.</Alert>
        <ButtonLink href="/admin" className="mt-4 w-full">Continue to the console</ButtonLink>
      </AuthShell>
    );
  }

  if (admin.totp_enabled && !setup) {
    return (
      <AuthShell title="Two-step sign-in" footer={signOutLink}>
        <Alert tone="success" title="Already turned on">Your account is protected with an authenticator app.</Alert>
        <ButtonLink href="/admin" className="mt-4 w-full">Go to the console</ButtonLink>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Set up two-step sign-in"
      subtitle={admin.requires_2fa_enrolment ? "Admin accounts must use an authenticator app. Finish this once to continue." : "Add an authenticator app to protect your staff account."}
      footer={signOutLink}
    >
      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}

      {!setup ? (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-soft">
            <li>Install an authenticator app (for example Google Authenticator, Microsoft Authenticator or Authy).</li>
            <li>Select <strong>Generate key</strong> below and add the key to the app.</li>
            <li>Type the 6-digit code the app shows to confirm.</li>
          </ol>
          <Button className="w-full" loading={starting} onClick={() => void start()}>Generate key</Button>
        </div>
      ) : (
        <div className="space-y-5">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-soft">
            <li>In your authenticator app choose <strong>Add account</strong> then <strong>Enter a setup key</strong> (manual entry).</li>
            <li>Type the key below. Account name: your email. Type: time-based.</li>
            <li>Enter the 6-digit code the app now shows and select <strong>Turn on</strong>.</li>
          </ol>

          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">Setup key</p>
            <div className="flex items-stretch gap-2">
              <code className="num flex-1 select-all break-all rounded-md border border-line bg-canvas px-3 py-2.5 font-mono text-base font-semibold tracking-wider text-ink" aria-label="Authenticator setup key">
                {groupBy4(setup.secret)}
              </code>
              <Button variant="secondary" onClick={() => void copySecret()} icon={copied ? <Check className="h-4 w-4 text-brand-600" /> : <Copy className="h-4 w-4" />} aria-label="Copy setup key">
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">
              On a phone with the app installed you can also{" "}
              <a href={setup.otpauth_uri} className="font-medium text-brand-700 underline underline-offset-2">open this setup link in your authenticator app</a>.
              Treat the key like a password and do not share it.
            </p>
          </div>

          <form onSubmit={confirm} className="space-y-3" noValidate>
            <Input
              label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" required
              value={code} onChange={(e) => setCode(e.target.value)} error={codeError}
              hint="Codes change every 30 seconds. If it is rejected, check your device clock."
            />
            <Button type="submit" className="w-full" loading={confirming}>Turn on two-step sign-in</Button>
          </form>
          <p className="text-xs text-muted">Generating a new key replaces the previous one. <button type="button" className="underline" onClick={() => void start()}>Generate a new key</button></p>
        </div>
      )}
      {!admin.requires_2fa_enrolment && !done && (
        <p className="mt-4 text-center text-sm"><Link href="/admin" className="text-brand-700 hover:underline">Skip for now</Link></p>
      )}
    </AuthShell>
  );
}

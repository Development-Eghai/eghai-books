"use client";

import { useState } from "react";
import { Copy, ExternalLink, ShieldCheck } from "lucide-react";
import { Alert, Badge, Card, CardHeader, Modal } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, post } from "@/lib/api";
import { useMe } from "@/lib/session";
import { friendlyError } from "./errors";
import { copyText } from "./helpers";

interface Setup { secret: string; otpauth_uri: string }

const group4 = (s: string) => (s.match(/.{1,4}/g) ?? [s]).join(" ");

/**
 * Authenticator-app (TOTP) two-factor. No QR code is rendered (no QR library is installed): users type the secret into
 * their authenticator app, or open the otpauth link on a device that has one.
 * Note: `POST /auth/2fa/setup` turns 2FA off until the new secret is confirmed, so setup is only offered while it is off.
 */
export function TwoFactorCard() {
  const { me, mutate } = useMe();
  const toast = useToast();
  const enabled = !!me?.user.totp_enabled;
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | undefined>();
  const [disabling, setDisabling] = useState(false);

  async function start() {
    setBusy(true); setError(null);
    try {
      setSetup(await post<Setup>("/auth/2fa/setup"));
      setCode("");
    } catch (e) {
      setError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function enable(ev: React.FormEvent) {
    ev.preventDefault();
    const clean = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(clean)) { setCodeError("Enter the 6-digit code from your authenticator app."); return; }
    setBusy(true); setCodeError(undefined); setError(null);
    try {
      await post("/auth/2fa/enable", { code: clean });
      toast.success("Two-factor authentication is on.");
      setSetup(null); setCode("");
      await mutate();
    } catch (e) {
      if (e instanceof ApiError && e.fields.code) setCodeError(e.fields.code);
      else setError(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, what: string) {
    if (await copyText(text)) toast.success(`${what} copied.`);
    else toast.error("Couldn't copy automatically. Select the text and copy it manually.");
  }

  return (
    <Card>
      <CardHeader
        title="Two-factor authentication"
        description="Ask for a 6-digit code from an authenticator app (such as Google Authenticator, Microsoft Authenticator or Authy) each time you sign in."
        actions={enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
      />
      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}

      {enabled && !setup && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-ink-soft"><ShieldCheck size={18} className="text-brand-600" aria-hidden /> Your account asks for a code when you sign in.</p>
          <Button variant="secondary" onClick={() => setDisabling(true)}>Turn off</Button>
        </div>
      )}

      {!enabled && !setup && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">Two-factor authentication is off. Turn it on to protect your account if your password is ever exposed.</p>
          <Button loading={busy} onClick={() => void start()}>Set up two-factor</Button>
        </div>
      )}

      {setup && (
        <div className="space-y-5">
          <ol className="list-decimal space-y-4 pl-5 text-sm text-ink-soft marker:font-semibold marker:text-ink">
            <li>
              Open your authenticator app and add a new account using the <strong>setup key</strong> (choose &ldquo;Enter a setup key&rdquo; / &ldquo;time-based&rdquo;).
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                <code className="num break-all font-mono text-base font-semibold tracking-wider text-ink" aria-label="Setup key">{group4(setup.secret)}</code>
                <Button size="sm" variant="secondary" icon={<Copy size={14} aria-hidden />} onClick={() => void copy(setup.secret, "Setup key")}>Copy</Button>
              </div>
              <p className="mt-2 text-xs text-muted">
                Account name: <span className="font-medium text-ink-soft">{me?.user.email}</span> · Issuer: eGhai Books · Type: time-based.
              </p>
              <p className="mt-2 text-xs text-muted">
                On a phone with an authenticator app installed you can also{" "}
                <a href={setup.otpauth_uri} className="inline-flex items-center gap-1 font-medium text-brand-700 underline underline-offset-2">open the setup link <ExternalLink size={12} aria-hidden /></a>
                {" "}or{" "}
                <button type="button" className="font-medium text-brand-700 underline underline-offset-2" onClick={() => void copy(setup.otpauth_uri, "Setup link")}>copy the link</button>.
              </p>
            </li>
            <li>
              Enter the 6-digit code the app shows to confirm.
              <form onSubmit={enable} noValidate className="mt-2 flex max-w-sm flex-wrap items-start gap-2">
                <Input aria-label="6-digit code" className="w-40" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456"
                  value={code} error={codeError} onChange={(e) => setCode(e.target.value)} />
                <Button type="submit" loading={busy}>Turn on</Button>
                <Button variant="ghost" onClick={() => { setSetup(null); setCodeError(undefined); }}>Cancel setup</Button>
              </form>
            </li>
          </ol>
          <Alert tone="info">Keep the setup key somewhere safe. If you lose access to your authenticator app, you&apos;ll need it (or help from eGhai support) to sign in.</Alert>
        </div>
      )}

      {disabling && <DisableModal onClose={() => setDisabling(false)} onDone={async () => { setDisabling(false); toast.success("Two-factor authentication is off."); await mutate(); }} />}
    </Card>
  );
}

function DisableModal({ onClose, onDone }: { onClose: () => void; onDone: () => void | Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<string | null>(null);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!password) { setError("Enter your password to confirm."); return; }
    setBusy(true); setError(undefined); setGeneral(null);
    try {
      await post("/auth/2fa/disable", { password });
      await onDone();
    } catch (e) {
      if (e instanceof ApiError && e.fields.password) setError(e.fields.password);
      else setGeneral(friendlyError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} size="sm" title="Turn off two-factor authentication?"
      description="Your account will be protected by your password alone."
      footer={<><Button variant="secondary" onClick={onClose}>Keep it on</Button><Button type="submit" form="disable-2fa" variant="danger" loading={busy}>Turn off</Button></>}>
      <form id="disable-2fa" onSubmit={submit} noValidate className="space-y-3">
        {general && <Alert tone="danger">{general}</Alert>}
        <Input label="Your password" type="password" required autoComplete="current-password" value={password} error={error} onChange={(e) => setPassword(e.target.value)} />
      </form>
    </Modal>
  );
}

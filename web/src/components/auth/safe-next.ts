/**
 * Post-login redirect targets. Only same-origin relative paths are accepted so a crafted `?next=` link can never send a
 * freshly signed-in user to another site (open-redirect protection).
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim();
  if (v.length === 0 || v.length > 600) return null;
  if (!v.startsWith("/") || v.startsWith("//")) return null; // "//evil.com" is protocol-relative
  if (v.includes("\\")) return null; // browsers treat "\" like "/"
  if (/[\u0000-\u001f\u007f]/.test(v)) return null; // control characters / header injection
  return v;
}

/** An invitation link: the one `next` target that is honoured even when the user has no workspace yet. */
export function isInviteTarget(path: string | null): boolean {
  return !!path && /^\/accept-invite(\?|$)/.test(path);
}

/** Where to go once a signed-in user's state is known. */
export function postAuthDestination(hasWorkspace: boolean, next: string | null): string {
  if (next && (hasWorkspace || isInviteTarget(next))) return next;
  return hasWorkspace ? "/app" : "/register";
}

export function inviteLink(token: string): string {
  return `/accept-invite?token=${encodeURIComponent(token)}`;
}

export function loginLinkWithNext(path: string): string {
  return `/login?next=${encodeURIComponent(path)}`;
}

export function registerLinkWithNext(path: string): string {
  return `/register?next=${encodeURIComponent(path)}`;
}

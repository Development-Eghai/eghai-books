import type { FieldValues, Path, UseFormSetError, UseFormSetFocus } from "react-hook-form";
import { ApiError } from "@/lib/api";

/**
 * Show a thrown API error on a react-hook-form form.
 *
 *  - 422 `fields` entries whose key is in `known` are attached to that input (server messages are authoritative).
 *  - `aliases` maps server field names to form field names (e.g. `registrations.0.gstin` -> `registrations.0.gstin`).
 *  - The first invalid input in DOM order (the order of `known`) gets focus.
 *  - Anything that cannot be attached to an input is returned as a single message for an <Alert>.
 */
export function showApiError<T extends FieldValues>(
  e: unknown,
  form: { setError: UseFormSetError<T>; setFocus: UseFormSetFocus<T> },
  known: readonly string[],
  aliases: Record<string, string> = {},
): string | null {
  if (!(e instanceof ApiError)) return "Something went wrong. Please try again.";
  const attached = new Set<string>();
  const leftovers: string[] = [];
  for (const [rawKey, message] of Object.entries(e.fields)) {
    const key = aliases[rawKey] ?? rawKey;
    if (known.includes(key) || /^registrations\.\d+\./.test(key)) {
      form.setError(key as Path<T>, { type: "server", message });
      attached.add(key);
    } else {
      leftovers.push(message);
    }
  }
  const first = known.find((k) => attached.has(k)) ?? [...attached][0];
  if (first) form.setFocus(first as Path<T>);
  if (leftovers.length > 0) return leftovers.join(" ");
  if (attached.size > 0) return null;
  return e.message;
}

/** Seconds mentioned in a server throttling message ("Please wait 42 seconds ..."), else `fallback`. */
export function secondsFromMessage(message: string, fallback = 60): number {
  const m = message.match(/(\d+)\s*(?:second|sec)/i);
  return m ? Math.max(1, Math.min(3600, Number(m[1]))) : fallback;
}

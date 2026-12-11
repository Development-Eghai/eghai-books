/**
 * API client for the eGhai Books FastAPI backend (same-origin, proxied at /api).
 *
 *  - Session cookies are HttpOnly and managed by the server; this client never sees tokens.
 *  - Unsafe methods send the CSRF token (double-submit cookie) in `X-CSRF-Token`.
 *  - Money and quantities are STRINGS in JSON. Never parse them with parseFloat for arithmetic; format only.
 *  - Errors are normalised to ApiError with a stable `code` (see docs/API_SPECIFICATION.md).
 */
import useSWR, { type SWRConfiguration } from "swr";

export const API_BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  details: Record<string, unknown> | undefined;
  requestId: string | undefined;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>, details?: Record<string, unknown>, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields ?? {};
    this.details = details;
    this.requestId = requestId;
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const m = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.$?*|{}()[\]\\/+^]/g, "\\$&") + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : undefined;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Use the separate admin session/CSRF cookies (eGhai Books Admin). */
  admin?: boolean;
  params?: Record<string, string | number | boolean | null | undefined>;
  signal?: AbortSignal;
}

export function buildPath(path: string, params?: RequestOptions["params"]): string {
  const base = path.startsWith("/api/") ? path : API_BASE + path;
  if (!params) return base;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const token = readCookie(opts.admin ? "eghai_admin_csrf" : "eghai_csrf");
    if (token) headers["X-CSRF-Token"] = token;
  }
  let res: Response;
  try {
    res = await fetch(buildPath(path, opts.params), {
      method,
      headers,
      credentials: "same-origin",
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch {
    throw new ApiError(0, "network_error", "We couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; fields?: Record<string, string>; details?: Record<string, unknown>; request_id?: string } } | null)?.error;
    throw new ApiError(
      res.status,
      e?.code ?? "http_error",
      e?.message ?? "Something went wrong. Please try again.",
      e?.fields,
      e?.details,
      e?.request_id,
    );
  }
  return data as T;
}

export const get = <T,>(path: string, opts?: Omit<RequestOptions, "method" | "body">) => api<T>(path, { ...opts, method: "GET" });
export const post = <T,>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) => api<T>(path, { ...opts, method: "POST", body });
export const put = <T,>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) => api<T>(path, { ...opts, method: "PUT", body });
export const patch = <T,>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) => api<T>(path, { ...opts, method: "PATCH", body });
export const del = <T,>(path: string, opts?: Omit<RequestOptions, "method" | "body">) => api<T>(path, { ...opts, method: "DELETE" });

/** SWR hook for GETs. Pass `null` as the path to skip fetching. Set `admin` for the admin console. */
export function useApi<T>(
  path: string | null,
  opts?: { admin?: boolean; params?: RequestOptions["params"]; swr?: SWRConfiguration<T, ApiError> },
) {
  const key = path ? buildPath(path, opts?.params) : null;
  return useSWR<T, ApiError>(key ? [key, opts?.admin ? "admin" : "client"] : null, ([k, kind]: [string, string]) => api<T>(k, { admin: kind === "admin" }), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
    ...opts?.swr,
  });
}

/** Turn any thrown value into a message that is safe to show a user. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}

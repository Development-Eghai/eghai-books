import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";
const isProd = process.env.NODE_ENV === "production";

// Production CSP. Next.js needs inline bootstrap scripts; tighten with nonces later (see docs/SECURITY.md).
const csp = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const config: NextConfig = {
  // The Docker image sets NEXT_OUTPUT=standalone to get a self-contained server bundle; local builds are unaffected.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  // NEXT_BUILD_CPUS limits the static-generation workers on low-memory machines (unset = Next's default).
  experimental: process.env.NEXT_BUILD_CPUS ? { cpus: Number(process.env.NEXT_BUILD_CPUS) } : undefined,
  // The browser only ever talks to ONE origin: /api/* is proxied to the FastAPI service, so session cookies are
  // first-party (no CORS) in development exactly as behind the Caddy reverse proxy in production.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
    ];
    if (isProd) {
      base.push({ key: "Content-Security-Policy", value: csp });
      base.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers: base }];
  },
};

export default config;

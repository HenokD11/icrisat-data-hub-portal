/** Content-Security-Policy for server-rendered pages, with a fresh nonce for each response. */
import { randomBytes } from "node:crypto";

export function newNonce(): string {
  return randomBytes(16).toString("base64");
}

// Production only: Vite's development server injects its own inline scripts.
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Headers for every page and data response, so the portal is covered before a reverse proxy exists. */
export function securityHeaders(headers: Headers): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // Browsers ignore it over http, so local and CI runs are unaffected. includeSubDomains is the domain owner's call.
  if (process.env.NODE_ENV === "production") headers.set("Strict-Transport-Security", "max-age=63072000");
}

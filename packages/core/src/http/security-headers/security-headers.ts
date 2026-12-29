import { validateHeaderName, validateHeaderValue } from "node:http";
import type { HttpResponse } from "../http-message";

/** Headers by name. `null` leaves out a default header. */
export type SecurityHeaders = Readonly<Record<string, string | null>>;

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
].join("; ");

const DEFAULT_HEADERS: SecurityHeaders = {
  "content-security-policy": CONTENT_SECURITY_POLICY,
  "x-content-type-options": "nosniff",
};

/** Returns the default headers with `changes`. Throws for a header that cannot be sent. */
export function resolveSecurityHeaders(changes: SecurityHeaders = {}): HttpResponse["headers"] {
  const lowercaseChanges = Object.fromEntries(
    Object.entries(changes).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const headers = Object.entries({ ...DEFAULT_HEADERS, ...lowercaseChanges }).filter(
    (header): header is [string, string] => header[1] !== null,
  );
  for (const [name, value] of headers) {
    validateHeaderName(name);
    validateHeaderValue(name, value);
  }
  return Object.fromEntries(headers);
}

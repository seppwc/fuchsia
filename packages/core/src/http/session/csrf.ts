import type { IncomingHttpHeaders } from "node:http";
import type { SessionStore } from "./session-store";

/** A token for the forms of a page, or `null` without a valid session. */
export function issueCsrfToken(
  session: SessionStore | undefined,
  headers: IncomingHttpHeaders,
): string | null {
  const sessionToken = session?.readRawSessionToken(headers);
  return session && sessionToken && session.readSession(headers) !== null
    ? session.generateCsrfToken(sessionToken)
    : null;
}

export function verifyCookieCsrf(
  session: SessionStore,
  headers: IncomingHttpHeaders,
  formCsrfToken: string | undefined,
): boolean {
  const rawSessionToken = session.readRawSessionToken(headers);
  const hasCookieSession =
    rawSessionToken !== null &&
    session.readSession(headers) !== null &&
    !headers["authorization"];
  if (!hasCookieSession) {
    return true;
  }
  const headerCsrf = headers["x-csrf-token"];
  const csrfToken =
    (typeof headerCsrf === "string" ? headerCsrf : undefined) ?? formCsrfToken;
  return Boolean(csrfToken && session.verifyCsrfToken(csrfToken, rawSessionToken));
}

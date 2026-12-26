import type { IncomingHttpHeaders } from "node:http";
import type { OperationOutcome } from "../application/outcome";
import { toLocalUrl } from "../url/local-url";
import { httpStatusOf, UNPROCESSABLE_CONTENT } from "./responses";
import type { SessionAuthReader } from "./session-csrf";

export function isFormUrlEncoded(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  return contentType.toLowerCase().split(";")[0]?.trim() === "application/x-www-form-urlencoded";
}

export function verifyCookieCsrf(
  session: SessionAuthReader,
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

function resolveFormRedirectTarget(
  url: URL,
  refererHeader: string | undefined,
): string | null {
  const redirectParam = url.searchParams.get("redirect");
  const redirectTarget = redirectParam?.startsWith("/") ? toLocalUrl(redirectParam) : null;
  if (redirectTarget) {
    return redirectTarget;
  }
  if (!refererHeader || !URL.canParse(refererHeader)) {
    return null;
  }
  const { pathname, search } = new URL(refererHeader);
  return toLocalUrl(`${pathname}${search}`);
}

function appendErrorQuery(location: string, errorCode: string): string {
  const parsed = new URL(location, "http://localhost");
  parsed.searchParams.set("error", errorCode);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function resolveFormRedirectLocation(
  url: URL,
  refererHeader: string | undefined,
  outcome: OperationOutcome,
): string | null {
  const redirectTarget = resolveFormRedirectTarget(url, refererHeader);
  if (!redirectTarget) {
    return null;
  }
  if (outcome.ok) {
    return redirectTarget;
  }
  return httpStatusOf(outcome) === UNPROCESSABLE_CONTENT
    ? appendErrorQuery(redirectTarget, outcome.error)
    : null;
}

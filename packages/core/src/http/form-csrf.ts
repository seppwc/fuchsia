import type { IncomingHttpHeaders } from "node:http";
import type { OperationOutcome } from "../application/outcome";
import { toLocalUrl } from "../url/local-url";
import { httpStatusOf } from "./responses";
import type { SessionStore } from "./session-csrf";

const ERROR_PARAM = "error";
/** Failures the visitor can correct in the form: invalid input, a conflict, or a declared error. */
const CORRECTABLE_STATUSES: ReadonlySet<number> = new Set([400, 409, 422]);

export function isFormUrlEncoded(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  return contentType.toLowerCase().split(";")[0]?.trim() === "application/x-www-form-urlencoded";
}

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

function readRedirectParam(url: URL, name: "redirect" | "errorRedirect"): string | null {
  const target = url.searchParams.get(name);
  return target?.startsWith("/") ? toLocalUrl(target) : null;
}

function readReferer(refererHeader: string | undefined): string | null {
  if (!refererHeader || !URL.canParse(refererHeader)) {
    return null;
  }
  const referer = new URL(refererHeader);
  // Left by an earlier attempt, and no longer true.
  referer.searchParams.delete(ERROR_PARAM);
  return toLocalUrl(`${referer.pathname}${referer.search}`);
}

function appendErrorQuery(location: string, errorCode: string): string {
  const parsed = new URL(location, "http://localhost");
  parsed.searchParams.set(ERROR_PARAM, errorCode);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function resolveFormRedirectLocation(
  url: URL,
  refererHeader: string | undefined,
  outcome: OperationOutcome,
): string | null {
  const successTarget = readRedirectParam(url, "redirect") ?? readReferer(refererHeader);
  if (outcome.ok) {
    return successTarget;
  }
  const errorTarget = readRedirectParam(url, "errorRedirect") ?? successTarget;
  return errorTarget && CORRECTABLE_STATUSES.has(httpStatusOf(outcome))
    ? appendErrorQuery(errorTarget, outcome.error)
    : null;
}

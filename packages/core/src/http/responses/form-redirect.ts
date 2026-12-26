import type { OperationOutcome } from "../../application/outcome";
import { toLocalUrl } from "../../url/local-url";
import { httpStatusOf } from "./responses";

const ERROR_PARAM = "error";

/** Failures the visitor can correct in the form: invalid input, a conflict, or a declared error. */
const CORRECTABLE_STATUSES: ReadonlySet<number> = new Set([400, 409, 422]);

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

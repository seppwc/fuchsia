import type { BuiltinError, Failure } from "../../application/outcome";
import type { HttpResponse } from "../http-message";

/** For responses that can differ for each visitor. */
export const NOT_CACHED = { "cache-control": "no-store" };

export const UNPROCESSABLE_CONTENT = 422;

export const STATUS_BY_BUILTIN_ERROR: Readonly<Record<BuiltinError, number>> = {
  invalidInput: 400,
  unauthenticated: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  internal: 500,
};

const BUILTIN_STATUSES = new Map<string, number>(
  Object.entries(STATUS_BY_BUILTIN_ERROR),
);

/** Errors that an operation or page declares are all `422`. */
export function httpStatusOf(outcome: { readonly ok: true } | Failure): number {
  return outcome.ok
    ? 200
    : (BUILTIN_STATUSES.get(outcome.error) ?? UNPROCESSABLE_CONTENT);
}

function textResponse(
  status: number,
  contentType: string,
  body: string,
  headers: HttpResponse["headers"] = {},
): HttpResponse {
  return {
    status,
    headers: {
      ...headers,
      "content-type": `${contentType}; charset=utf-8`,
      "content-length": String(Buffer.byteLength(body)),
    },
    body,
  };
}

export function htmlResponse(
  status: number,
  html: string,
  headers?: HttpResponse["headers"],
): HttpResponse {
  return textResponse(status, "text/html", html, headers);
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers?: HttpResponse["headers"],
): HttpResponse {
  return textResponse(status, "application/json", JSON.stringify(body), headers);
}

export function failureResponse(failure: Failure): HttpResponse {
  return jsonResponse(httpStatusOf(failure), failure);
}

export function redirectResponse(location: string): HttpResponse {
  return { status: 303, headers: { location }, body: "" };
}

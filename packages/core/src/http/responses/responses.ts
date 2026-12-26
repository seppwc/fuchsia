import type { OutgoingHttpHeaders, ServerResponse } from "node:http";
import type { BuiltinError, Failure } from "../../application/outcome";

/** For responses that can differ for each visitor. */
export const NOT_CACHED = { "cache-control": "no-store" };

const UNPROCESSABLE_CONTENT = 422;

const STATUS_BY_BUILTIN_ERROR: Readonly<Record<BuiltinError, number>> = {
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

function send(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string,
  headers: OutgoingHttpHeaders = {},
): void {
  res.writeHead(status, {
    ...headers,
    "content-type": `${contentType}; charset=utf-8`,
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

export function sendHtml(
  res: ServerResponse,
  status: number,
  html: string,
  headers?: OutgoingHttpHeaders,
): void {
  send(res, status, "text/html", html, headers);
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers?: OutgoingHttpHeaders,
): void {
  send(res, status, "application/json", JSON.stringify(body), headers);
}

export function sendFailure(res: ServerResponse, failure: Failure): void {
  sendJson(res, httpStatusOf(failure), failure);
}

export function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { location });
  res.end();
}

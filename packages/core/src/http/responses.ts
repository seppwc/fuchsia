import type { ServerResponse } from "node:http";
import type { BuiltinError, Failure } from "../application/outcome";

export const UNPROCESSABLE_CONTENT = 422;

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
): void {
  res.writeHead(status, {
    "content-type": `${contentType}; charset=utf-8`,
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

export function sendHtml(res: ServerResponse, html: string): void {
  send(res, 200, "text/html", html);
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  send(res, status, "application/json", JSON.stringify(body));
}

export function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { location });
  res.end();
}

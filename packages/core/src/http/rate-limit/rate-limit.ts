import type { CallContext } from "../../application/call-context";
import type { Failure } from "../../application/outcome";
import type { HttpResponse, RequestHeaders } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";

export const TOO_MANY_REQUESTS = 429;

export const RATE_LIMITED = { ok: false, error: "rateLimited" } as const satisfies Failure;

/** What is known about a request before its body is read and its actor is resolved. */
export interface RateLimitedRequest extends CallContext {
  /** `<context>.<name>` for an operation or page, `openapi`, or `public` for a file. */
  readonly name: string;
  readonly headers: RequestHeaders;
  /** The address that the connection comes from, which can be a proxy. Absent if unknown. */
  readonly clientAddress?: string;
}

export interface RateLimitExceeded {
  /** When to try again. Rounded up to whole seconds. */
  readonly retryAfterSeconds: number;
}

/** Counts a request, and returns `null` to let it through. */
export type RateLimit = (
  request: RateLimitedRequest,
) => Promise<RateLimitExceeded | null> | RateLimitExceeded | null;

export function checkRateLimit(
  rateLimit: RateLimit,
  name: string,
  { headers, clientAddress, context }: ReceivedRequest,
): ReturnType<RateLimit> {
  return rateLimit({ name, headers, clientAddress, ...context });
}

export function withRetryAfter(
  response: HttpResponse,
  { retryAfterSeconds }: RateLimitExceeded,
): HttpResponse {
  const retryAfter = String(Math.ceil(retryAfterSeconds));
  return { ...response, headers: { ...response.headers, "retry-after": retryAfter } };
}

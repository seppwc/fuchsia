import { createHash } from "node:crypto";
import { readHeader, type HttpResponse, type RequestHeaders } from "../http-message";

const NOT_MODIFIED = 304;
const WEAK_PREFIX = /^W\//;

/** From the content and not the time of a change, so that all servers agree on it. */
function entityTagOf(body: HttpResponse["body"]): string {
  return `"${createHash("sha256").update(body).digest("base64url")}"`;
}

/** Proxies that compress a response make its tag weak, which is still a match. */
function hasEntityTag(headers: RequestHeaders, entityTag: string): boolean {
  const knownTags = readHeader(headers, "if-none-match")?.split(",") ?? [];
  return knownTags.some((tag) => tag.trim().replace(WEAK_PREFIX, "") === entityTag);
}

/**
 * Lets browsers keep a successful response, if they ask each time whether it changed.
 * The answer has no body if it did not.
 */
export function withRevalidation(
  response: HttpResponse,
  requestHeaders: RequestHeaders,
): HttpResponse {
  if (response.status !== 200) {
    return response;
  }
  const entityTag = entityTagOf(response.body);
  const cacheHeaders = { etag: entityTag, "cache-control": "no-cache" };
  return hasEntityTag(requestHeaders, entityTag)
    ? { status: NOT_MODIFIED, headers: cacheHeaders, body: "" }
    : { ...response, headers: { ...response.headers, ...cacheHeaders } };
}

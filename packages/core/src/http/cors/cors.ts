import { readHeader, type HttpRequest, type HttpResponse, type RequestHandler } from "../http-message";
import { parseRequestUrl } from "../requests/request-url";
import { RPC_PREFIX } from "../routes/rpc-route";

export interface CorsOptions {
  /** Origins of the sites that may call operations, such as `https://app.example.com`. */
  readonly origins: readonly string[];
}

const NO_CONTENT = 204;
const PREFLIGHT_MAX_AGE_SECONDS = 600;

/** Throws for an origin that no browser sends, which would never match. */
export function assertCorsOrigins({ origins }: CorsOptions): void {
  for (const origin of origins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(
        `App option cors has the invalid origin "${origin}". Expected a scheme and a host without a path, such as "https://app.example.com".`,
      );
    }
  }
}

function isPreflight({ method, headers }: HttpRequest): boolean {
  return (
    method === "OPTIONS" && readHeader(headers, "access-control-request-method") !== undefined
  );
}

/** Any header is fine, because an allowed site may send what it wants. */
function preflightResponse({ headers }: HttpRequest): HttpResponse {
  const requestedHeaders = readHeader(headers, "access-control-request-headers");
  return {
    status: NO_CONTENT,
    headers: {
      "access-control-allow-methods": "GET, POST",
      ...(requestedHeaders && { "access-control-allow-headers": requestedHeaders }),
      "access-control-max-age": String(PREFLIGHT_MAX_AGE_SECONDS),
    },
    body: "",
  };
}

/**
 * Lets the pages of other sites call operations from a browser. Only `/rpc/` is
 * opened up, because the pages of the app contain CSRF tokens. Cookies stay out of it.
 */
export function withCors(handle: RequestHandler, { origins }: CorsOptions): RequestHandler {
  const allowedOrigins = new Set(origins);
  return async (request) => {
    if (!parseRequestUrl(request.target)?.pathname.startsWith(RPC_PREFIX)) {
      return handle(request);
    }
    const origin = readHeader(request.headers, "origin");
    const isAllowed = origin !== undefined && allowedOrigins.has(origin);
    const response =
      isAllowed && isPreflight(request) ? preflightResponse(request) : await handle(request);
    return {
      ...response,
      headers: {
        ...response.headers,
        ...(isAllowed && { "access-control-allow-origin": origin }),
        // Without it, a cache could give the response for one site to another.
        vary: "origin",
      },
    };
  };
}

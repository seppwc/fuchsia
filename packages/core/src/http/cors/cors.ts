import { readHeader, type HttpRequest, type HttpResponse, type RequestHandler } from "../http-message";
import { parseRequestUrl } from "../requests/request-url";
import { RPC_PREFIX } from "../routes/rpc-route";

const ANY_ORIGIN = "*";

export interface CorsOptions {
  /**
   * Origins of the sites that may call operations, such as `https://app.example.com`,
   * or `"*"` for every site.
   */
  readonly origins: readonly string[] | typeof ANY_ORIGIN;
}

const ALLOW_ORIGIN = "access-control-allow-origin";
const NO_CONTENT = 204;
const PREFLIGHT_MAX_AGE_SECONDS = 600;

/** Throws for an origin that no browser sends, which would never match. */
export function assertCorsOrigins({ origins }: CorsOptions): void {
  if (origins === ANY_ORIGIN) {
    return;
  }
  for (const origin of origins) {
    const isOrigin = URL.canParse(origin) && new URL(origin).origin === origin;
    // A pattern such as "https://*.example.com" is a valid URL.
    if (!isOrigin || origin.includes(ANY_ORIGIN)) {
      throw new Error(
        `App option cors has the invalid origin "${origin}". Expected a scheme and a host without a path, such as "https://app.example.com". To allow every site, use origins: "*".`,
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

/** The headers that say which site may read a response to a request from `origin`. */
function createOriginHeaders({
  origins,
}: CorsOptions): (origin: string | undefined) => Readonly<Record<string, string>> {
  if (origins === ANY_ORIGIN) {
    return () => ({ [ALLOW_ORIGIN]: ANY_ORIGIN });
  }
  const allowedOrigins = new Set(origins);
  // Without `vary`, a cache could give the response for one site to another.
  return (origin) => ({
    ...(origin !== undefined && allowedOrigins.has(origin) && { [ALLOW_ORIGIN]: origin }),
    vary: "origin",
  });
}

/**
 * Lets the pages of other sites call operations from a browser. Only `/rpc/` is
 * opened up, because the pages of the app contain CSRF tokens. Cookies stay out of it.
 */
export function withCors(handle: RequestHandler, options: CorsOptions): RequestHandler {
  const originHeaders = createOriginHeaders(options);
  return async (request) => {
    if (!parseRequestUrl(request.target)?.pathname.startsWith(RPC_PREFIX)) {
      return handle(request);
    }
    const headers = originHeaders(readHeader(request.headers, "origin"));
    const response =
      ALLOW_ORIGIN in headers && isPreflight(request)
        ? preflightResponse(request)
        : await handle(request);
    return { ...response, headers: { ...response.headers, ...headers } };
  };
}

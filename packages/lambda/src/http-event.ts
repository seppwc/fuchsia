import type { HttpRequest, HttpResponse } from "fuchsiajs";

const PAYLOAD_VERSION = "2.0";

/** The parts that are used of payload format 2.0, of function URLs and HTTP APIs. */
export interface LambdaHttpEvent {
  readonly version: string;
  readonly rawPath: string;
  readonly rawQueryString: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly cookies?: readonly string[];
  readonly body?: string;
  readonly isBase64Encoded: boolean;
  readonly requestContext: {
    readonly http: { readonly method: string; readonly sourceIp?: string };
  };
}

export interface LambdaHttpResult {
  readonly statusCode: number;
  readonly headers: Record<string, string>;
  readonly cookies: string[];
  readonly body: string;
  readonly isBase64Encoded: boolean;
}

export function toHttpRequest(event: LambdaHttpEvent): HttpRequest {
  if (event.version !== PAYLOAD_VERSION) {
    throw new Error(
      `lambda() only accepts payload format ${PAYLOAD_VERSION}, from a function URL or an API Gateway HTTP API.`,
    );
  }
  const { rawPath, rawQueryString, headers, cookies, body = "", isBase64Encoded } = event;
  const { method, sourceIp } = event.requestContext.http;
  return {
    method,
    target: rawQueryString ? `${rawPath}?${rawQueryString}` : rawPath,
    headers: cookies ? { ...headers, cookie: cookies.join("; ") } : headers,
    body: Buffer.from(body, isBase64Encoded ? "base64" : "utf8"),
    clientAddress: sourceIp,
  };
}

export function toLambdaResult(
  { status, headers, body }: HttpResponse,
  method: string,
): LambdaHttpResult {
  const { "set-cookie": cookie, ...otherHeaders } = headers;
  const isBinary = typeof body !== "string";
  const text = isBinary ? Buffer.from(body).toString("base64") : body;
  return {
    statusCode: status,
    headers: otherHeaders,
    cookies: cookie === undefined ? [] : [cookie],
    body: method === "HEAD" ? "" : text,
    isBase64Encoded: isBinary,
  };
}

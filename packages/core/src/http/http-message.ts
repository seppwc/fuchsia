import type { Readable } from "node:stream";

/** With lowercase names. */
export type RequestHeaders = Readonly<Record<string, string | string[] | undefined>>;

/** A request from any runtime, such as a `node:http` server or a cloud function. */
export interface HttpRequest {
  readonly method: string;
  /** The path and query string, or the absolute URL that proxies send. */
  readonly target: string;
  readonly headers: RequestHeaders;
  /** A stream, or the whole body if the runtime has already read it. */
  readonly body: Readable | Uint8Array;
  /** The address that the connection comes from, in runtimes that can tell. */
  readonly clientAddress?: string;
  /** Aborts when the client disconnects, in runtimes that can tell. */
  readonly signal?: AbortSignal;
}

export interface HttpResponse {
  readonly status: number;
  /** With lowercase names. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array;
}

/** Answers every request, also when it fails. */
export type RequestHandler = (request: HttpRequest) => Promise<HttpResponse>;

export function readHeader(headers: RequestHeaders, name: string): string | undefined {
  const header = headers[name];
  return Array.isArray(header) ? header.join(", ") : header;
}

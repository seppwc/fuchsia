import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ContextLayout } from "../application/layout";
import type { Actor, OperationDefinition } from "../application/operation";
import {
  OperationExecutor,
  type AuthPort,
  type EventDispatcherPort,
  type RpcCall,
  type TransactionPort,
} from "../application/operation-executor";
import { invalidInputOutcome } from "../application/operation-result";
import type {
  PageDefinition,
  Renderer,
  TemplateRenderer,
} from "../application/page";
import { PageExecutor, type PageAuthPort } from "../application/page-executor";
import type { PolicyDefinition } from "../application/policy";
import { PolicyDispatcher } from "../application/policy-dispatcher";
import type { PortAdapter, PortKind } from "../application/ports";
import { buildSchemaDocument } from "../application/schema-document";
import { loadContexts, type LoadedContexts } from "../node/context-loader";
import { HtmlTemplateRenderer } from "../template/html-renderer";
import {
  isFormUrlEncoded,
  resolveFormRedirectLocation,
  sendRedirect,
  verifyCookieCsrf,
} from "./form-csrf";
import { servePublicFile } from "./public-files";
import { parseSearchParamsInput } from "./query-input";

export type ContextsInput =
  | string
  | LoadedContexts
  | ReadonlyMap<string, OperationDefinition>
  | Readonly<Record<string, OperationDefinition>>;

export type PagesInput =
  | ReadonlyMap<string, PageDefinition>
  | Readonly<Record<string, PageDefinition>>;

export interface SessionAuthReader {
  readonly cookieName: string;
  readRawSessionToken(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): string | null;
  readSession(
    headers: Readonly<Record<string, string | string[] | undefined>> | undefined,
  ): unknown;
  verifyCsrfToken(token: string, sessionToken?: string): boolean;
}

export interface ServeOptions<TView = unknown> {
  readonly contexts: ContextsInput;
  readonly pages?: PagesInput;
  readonly policies?: readonly PolicyDefinition[];
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly authenticate?: AuthPort | AuthPort["resolveActor"];
  readonly session?: SessionAuthReader;
  readonly transaction?: TransactionPort;
  readonly eventDispatcher?: EventDispatcherPort;
  readonly renderer?: Renderer<TView>;
  readonly templateRenderer?: TemplateRenderer;
  readonly publicDir?: string;
  readonly port?: number;
  readonly hostname?: string;
  readonly maxBodyBytes?: number;
  readonly onError?: (error: unknown, call: RpcCall) => void;
}

export interface FuchsiaServer {
  readonly port: number;
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

const DEFAULT_PORT = 3000;
const DEFAULT_HOSTNAME = "127.0.0.1";
const DEFAULT_MAX_BODY_BYTES = 1_048_576;

class PayloadTooLargeError extends Error {
  constructor(maxBodyBytes: number) {
    super(`Request body exceeded maximum size of ${maxBodyBytes} bytes.`);
    this.name = "PayloadTooLargeError";
  }
}

function isLoadedContexts(value: ContextsInput): value is LoadedContexts {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Map) &&
    "operations" in value &&
    value.operations instanceof Map
  );
}

function toPagesMap(pages?: PagesInput): ReadonlyMap<string, PageDefinition> {
  if (!pages) {
    return new Map();
  }
  return pages instanceof Map ? pages : new Map(Object.entries(pages));
}

async function resolveContexts(
  contexts: ContextsInput,
  explicitPages?: PagesInput,
  explicitPolicies?: readonly PolicyDefinition[],
): Promise<{
  operations: ReadonlyMap<string, OperationDefinition>;
  pages: ReadonlyMap<string, PageDefinition>;
  policies: readonly PolicyDefinition[];
}> {
  if (typeof contexts === "string") {
    const loaded = await loadContexts(contexts);
    return {
      operations: loaded.operations,
      pages: explicitPages ? toPagesMap(explicitPages) : loaded.pages,
      policies: explicitPolicies ?? loaded.policies,
    };
  }
  if (isLoadedContexts(contexts)) {
    return {
      operations: contexts.operations,
      pages: explicitPages ? toPagesMap(explicitPages) : contexts.pages,
      policies: explicitPolicies ?? contexts.policies,
    };
  }
  if (contexts instanceof Map) {
    return {
      operations: contexts,
      pages: toPagesMap(explicitPages),
      policies: explicitPolicies ?? [],
    };
  }
  return {
    operations: new Map(Object.entries(contexts)),
    pages: toPagesMap(explicitPages),
    policies: explicitPolicies ?? [],
  };
}

function findPageEntry(
  pages: ReadonlyMap<string, PageDefinition>,
  ctxSegment: string,
  pageSegment: string,
): { readonly pageName: string; readonly pageDef: PageDefinition } | null {
  const directName = `${ctxSegment}.${pageSegment}`;
  const direct = pages.get(directName);
  if (direct) {
    return { pageName: directName, pageDef: direct };
  }

  const parsed = ContextLayout.parsePagePath(`${ctxSegment}/pages/${pageSegment}.page.ts`);
  if (parsed) {
    const camel = pages.get(parsed.pageName);
    if (camel) {
      return { pageName: parsed.pageName, pageDef: camel };
    }
  }

  return null;
}

function isActorLike(value: unknown): value is Actor {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

function resolveAuthPort(
  authenticate: ServeOptions["authenticate"],
  session?: SessionAuthReader,
): AuthPort | undefined {
  if (authenticate) {
    if (typeof authenticate === "function") {
      return { resolveActor: authenticate };
    }
    return authenticate;
  }
  if (session) {
    return {
      resolveActor: (call) => {
        const data = session.readSession(call.headers);
        return isActorLike(data) ? data : null;
      },
    };
  }
  return undefined;
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-length": Buffer.byteLength(html),
  });
  res.end(html);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readRequestBody(req: IncomingMessage, maxBodyBytes: number): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (error: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      rejectBody(error);
    };

    req.on("data", (chunk: Buffer | string) => {
      if (settled) {
        return;
      }
      const bufferChunk = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      totalBytes += bufferChunk.length;
      if (totalBytes > maxBodyBytes) {
        fail(new PayloadTooLargeError(maxBodyBytes));
        return;
      }
      chunks.push(bufferChunk);
    });

    req.on("end", () => {
      if (settled) {
        return;
      }
      settled = true;
      resolveBody(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", fail);
  });
}

export async function serve<TView = unknown>(
  options: ServeOptions<TView>,
): Promise<FuchsiaServer> {
  const { operations, pages, policies } = await resolveContexts(
    options.contexts,
    options.pages,
    options.policies,
  );
  const auth = resolveAuthPort(options.authenticate, options.session);
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const eventDispatcher =
    options.eventDispatcher ??
    (policies.length > 0
      ? new PolicyDispatcher({
          policies,
          adapters: options.adapters,
          transaction: options.transaction,
          onError: (error, domainEvent) => {
            options.onError?.(error, {
              operationName: `policy:${domainEvent.type}`,
              input: domainEvent,
            });
          },
        })
      : undefined);

  const executor = new OperationExecutor({
    operations,
    adapters: options.adapters,
    auth,
    transaction: options.transaction,
    eventDispatcher,
    onError: options.onError,
  });

  const pageAuth: PageAuthPort | undefined = auth
    ? {
        resolveActor: (call) =>
          auth.resolveActor({
            operationName: call.pageName,
            input: call.input,
            actor: call.actor,
            headers: call.headers,
          }),
      }
    : undefined;

  const pageExecutor = new PageExecutor<TView>({
    pages,
    adapters: options.adapters,
    auth: pageAuth,
    templateRenderer: options.templateRenderer ?? new HtmlTemplateRenderer(),
    renderer: options.renderer,
    onError: options.onError
      ? (error, call) => {
          options.onError?.(error, {
            operationName: call.pageName,
            input: call.input,
            actor: call.actor,
            headers: call.headers,
          });
        }
      : undefined,
  });

  const schemaDocument = buildSchemaDocument(operations);

  const server = createServer(async (req, res) => {
    let operationName = "";
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");

      if (method === "GET" && url.pathname === "/schema") {
        sendJson(res, 200, schemaDocument);
        return;
      }

      if (method === "GET" && url.pathname.startsWith("/public/")) {
        await servePublicFile(res, url.pathname.slice("/public/".length), options.publicDir);
        return;
      }

      if (method === "GET") {
        const pageMatch = /^\/([^/]+)\/([^/]+)$/.exec(url.pathname);
        if (pageMatch) {
          let ctxSegment: string;
          let pageSegment: string;
          try {
            ctxSegment = decodeURIComponent(pageMatch[1]!);
            pageSegment = decodeURIComponent(pageMatch[2]!);
          } catch {
            sendJson(res, 400, { ok: false, error: "invalidInput" });
            return;
          }

          const matched = findPageEntry(pages, ctxSegment, pageSegment);
          if (matched) {
            operationName = matched.pageName;
            const queryInput = parseSearchParamsInput(
              url.searchParams,
              matched.pageDef.input.toIr(),
            );
            const outcome = await pageExecutor.execute({
              pageName: matched.pageName,
              input: queryInput,
              headers: req.headers,
            });
            if (outcome.status === 200) {
              sendHtml(res, 200, outcome.html);
              return;
            }
            if (outcome.status === 400 || outcome.status === 422) {
              sendJson(res, outcome.status, {
                ok: false,
                error: outcome.error,
                data: outcome.data,
              });
              return;
            }
            sendJson(res, outcome.status, { ok: false, error: outcome.error });
            return;
          }
        }
      }

      if (method === "POST" && url.pathname.startsWith("/rpc/")) {
        operationName = url.pathname.slice("/rpc/".length);
        if (!operationName) {
          sendJson(res, 404, { ok: false, error: "notFound" });
          return;
        }

        const matchedOperation = operations.get(operationName);
        const rawBody = await readRequestBody(req, maxBodyBytes);
        const isFormPost = isFormUrlEncoded(req.headers["content-type"]);

        let parsedInput: unknown = {};
        let formCsrfToken: string | undefined;

        if (isFormPost) {
          const formParams = new URLSearchParams(rawBody);
          formCsrfToken = formParams.get("_csrf") ?? undefined;
          parsedInput = parseSearchParamsInput(
            formParams,
            matchedOperation?.input.toIr(),
            new Set(["_csrf"]),
          );
        } else if (rawBody.trim().length > 0) {
          try {
            parsedInput = JSON.parse(rawBody);
          } catch {
            const invalidOutcome = invalidInputOutcome([
              { path: [], code: "invalid_json", message: "Invalid JSON request body" },
            ]);
            sendJson(res, invalidOutcome.status, invalidOutcome.body);
            return;
          }
        }

        if (
          matchedOperation?.kind === "command" &&
          options.session &&
          !verifyCookieCsrf(options.session, req.headers, formCsrfToken)
        ) {
          sendJson(res, 403, { ok: false, error: "forbidden" });
          return;
        }

        const outcome = await executor.execute({
          operationName,
          input: parsedInput,
          headers: req.headers,
        });

        if (isFormPost) {
          const redirectLocation = resolveFormRedirectLocation(
            url,
            req.headers.referer,
            outcome,
          );
          if (redirectLocation) {
            sendRedirect(res, 303, redirectLocation);
            return;
          }
        }

        sendJson(res, outcome.status, outcome.body);
        return;
      }

      sendJson(res, 404, { ok: false, error: "notFound" });
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, 413, { ok: false, error: "payloadTooLarge" });
        return;
      }
      options.onError?.(error, {
        operationName,
        input: undefined,
        headers: req.headers,
      });
      sendJson(res, 500, { ok: false, error: "internal" });
    }
  });

  const requestedPort = options.port ?? DEFAULT_PORT;
  const hostname = options.hostname ?? DEFAULT_HOSTNAME;

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(requestedPort, hostname, () => {
      server.off("error", rejectListen);
      resolveListen();
    });
  });

  const address = server.address() as AddressInfo;
  const boundPort = address.port;

  return {
    port: boundPort,
    url: `http://${hostname}:${boundPort}`,
    server,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.close((err) => {
          if (err) {
            rejectClose(err);
            return;
          }
          resolveClose();
        });
      }),
  };
}

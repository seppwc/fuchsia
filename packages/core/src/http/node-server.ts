import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { OperationDefinition } from "../application/operation";
import {
  OperationExecutor,
  type AuthPort,
  type EventDispatcherPort,
  type RpcCall,
  type TransactionPort,
} from "../application/operation-executor";
import { invalidInputOutcome } from "../application/operation-result";
import type { PolicyDefinition } from "../application/policy";
import { PolicyDispatcher } from "../application/policy-dispatcher";
import type { PortAdapter, PortKind } from "../application/ports";
import { buildSchemaDocument } from "../application/schema-document";
import { loadContexts, type LoadedContexts } from "../node/context-loader";

export type ContextsInput =
  | string
  | LoadedContexts
  | ReadonlyMap<string, OperationDefinition>
  | Readonly<Record<string, OperationDefinition>>;

export interface ServeOptions {
  readonly contexts: ContextsInput;
  readonly policies?: readonly PolicyDefinition[];
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly authenticate?: AuthPort | AuthPort["resolveActor"];
  readonly transaction?: TransactionPort;
  readonly eventDispatcher?: EventDispatcherPort;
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

async function resolveContexts(
  contexts: ContextsInput,
  explicitPolicies?: readonly PolicyDefinition[],
): Promise<{
  operations: ReadonlyMap<string, OperationDefinition>;
  policies: readonly PolicyDefinition[];
}> {
  if (typeof contexts === "string") {
    const loaded = await loadContexts(contexts);
    return {
      operations: loaded.operations,
      policies: explicitPolicies ?? loaded.policies,
    };
  }
  if (isLoadedContexts(contexts)) {
    return {
      operations: contexts.operations,
      policies: explicitPolicies ?? contexts.policies,
    };
  }
  if (contexts instanceof Map) {
    return {
      operations: contexts,
      policies: explicitPolicies ?? [],
    };
  }
  return {
    operations: new Map(Object.entries(contexts)),
    policies: explicitPolicies ?? [],
  };
}

function resolveAuthPort(
  authenticate: ServeOptions["authenticate"],
): AuthPort | undefined {
  if (!authenticate) {
    return undefined;
  }
  if (typeof authenticate === "function") {
    return { resolveActor: authenticate };
  }
  return authenticate;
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

export async function serve(options: ServeOptions): Promise<FuchsiaServer> {
  const { operations, policies } = await resolveContexts(options.contexts, options.policies);
  const auth = resolveAuthPort(options.authenticate);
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

      if (method === "POST" && url.pathname.startsWith("/rpc/")) {
        operationName = url.pathname.slice("/rpc/".length);
        if (!operationName) {
          sendJson(res, 404, { ok: false, error: "notFound" });
          return;
        }

        const rawBody = await readRequestBody(req, maxBodyBytes);
        let parsedInput: unknown = {};
        if (rawBody.trim().length > 0) {
          try {
            parsedInput = JSON.parse(rawBody);
          } catch {
            const invalidOutcome = invalidInputOutcome([
              { path: [], message: "Invalid JSON request body" },
            ]);
            sendJson(res, invalidOutcome.status, invalidOutcome.body);
            return;
          }
        }

        const outcome = await executor.execute({
          operationName,
          input: parsedInput,
          headers: req.headers,
        });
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

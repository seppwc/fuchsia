import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Authenticate, EntryPointCall } from "../application/entry-point";
import { OperationExecutor } from "../application/operations/operation-executor";
import type { EventDispatcherPort, EventRecorderPort } from "../application/events/event-ports";
import type { TransactionPort } from "../application/transaction";
import type { GuardAccess } from "../application/access/guard";
import { builtinFailure } from "../application/outcome";
import type { Renderer, TemplateRenderer } from "../application/pages/page";
import type { IdempotencyStore } from "../application/operations/idempotency";
import { OutboxRecorder, type OutboxStore } from "../application/events/outbox";
import { OutboxRelay, type RelaySettings } from "../application/events/outbox-relay";
import { PageExecutor } from "../application/pages/page-executor";
import { PolicyDispatcher } from "../application/policies/policy-dispatcher";
import type { PortAdapter, PortKind } from "../application/ports/ports";
import type { Actor } from "../application/access/roles";
import { buildSchemaDocument } from "../application/operations/schema-document";
import { loadContexts, type LoadedContexts } from "../node/context-loader";
import { fileTemplateLoader, resolveTemplatePath } from "../node/template-file";
import { HtmlTemplateRenderer } from "../template/html-renderer";
import { FailureResponder } from "./failure-responder";
import { PayloadTooLargeError } from "./request-body";
import { sendJson } from "./responses";
import { PageRoute, PublicFileRoute, RpcRoute, SchemaRoute, type Route } from "./routes";
import { SessionCommands, type SessionCommandNames } from "./session-commands";
import type { SessionStore } from "./session-csrf";

export interface OutboxOptions {
  readonly store: OutboxStore;
  /** `false` if another process runs an `OutboxRelay`. */
  readonly relay?: RelaySettings | false;
}

export interface ServeOptions<TView = unknown> {
  /** The contexts directory, or contexts that are already loaded. */
  readonly contexts: string | Partial<LoadedContexts>;
  /** Exactly one for every port in use. */
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  /** Resolves the actor. Defaults to the actor stored in `session`. */
  readonly authenticate?: Authenticate;
  /** Enables CSRF checks for commands, and adds CSRF tokens to the forms of pages. */
  readonly session?: SessionStore;
  /** The commands that start and end a `session`. */
  readonly sessionCommands?: SessionCommandNames;
  /**
   * A public page that browsers get instead of a JSON failure. Its input is
   * `{ status: t.int(), error: t.string() }`.
   */
  readonly errorPage?: string;
  /** Wraps every command and every policy run. */
  readonly transaction?: TransactionPort;
  /** Replaces the dispatcher that runs policies. */
  readonly eventDispatcher?: EventDispatcherPort;
  /**
   * Stores events in the transaction of the command, and runs policies from there
   * with retries. Requires a `transaction`.
   */
  readonly outbox?: OutboxOptions;
  /**
   * Lets clients repeat a command safely, with an `Idempotency-Key` header.
   * Requires a `transaction`.
   */
  readonly idempotency?: IdempotencyStore;
  /** Required for pages that use `view`. */
  readonly renderer?: Renderer<TView>;
  readonly templateRenderer?: TemplateRenderer;
  /** Serves a description of every operation at `/schema`, to those `access` allows. */
  readonly schema?: { readonly access: GuardAccess };
  /** Served at `/public/`. */
  readonly publicDir?: string;
  readonly port?: number;
  readonly hostname?: string;
  readonly maxBodyBytes?: number;
  /** Without it, the errors behind a `500` are not logged. */
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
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
const PAYLOAD_TOO_LARGE = 413;
const NO_CONTEXTS: LoadedContexts = { operations: {}, pages: {}, policies: {} };

function isActor(value: unknown): value is Actor {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

function authenticateWithSession(session: SessionStore): Authenticate {
  return (call) => {
    const sessionData = session.readSession(call.headers);
    return isActor(sessionData) ? sessionData : null;
  };
}

function createPolicyDispatcher(
  policies: LoadedContexts["policies"],
  { adapters, transaction, onError }: Pick<ServeOptions, "adapters" | "transaction" | "onError">,
): PolicyDispatcher {
  return new PolicyDispatcher({
    policies,
    adapters,
    transaction,
    onError: (error, domainEvent) =>
      onError?.(error, { name: `policy:${domainEvent.type}`, input: domainEvent }),
  });
}

interface EventDelivery {
  readonly eventDispatcher: EventDispatcherPort;
  readonly eventRecorder?: EventRecorderPort;
  readonly relay?: OutboxRelay;
}

function createEventDelivery(
  policies: LoadedContexts["policies"],
  options: Pick<
    ServeOptions,
    "adapters" | "transaction" | "onError" | "eventDispatcher" | "outbox"
  >,
): EventDelivery {
  const { adapters, transaction, onError, eventDispatcher, outbox } = options;
  if (!outbox) {
    return { eventDispatcher: eventDispatcher ?? createPolicyDispatcher(policies, options) };
  }
  if (eventDispatcher) {
    throw new Error("serve() accepts either outbox or eventDispatcher, not both.");
  }
  if (!transaction) {
    throw new Error("serve() option outbox requires a transaction.");
  }

  const { store } = outbox;
  const eventRecorder = new OutboxRecorder({ policies, store });
  if (outbox.relay === false) {
    return { eventRecorder, eventDispatcher: { dispatch: () => undefined } };
  }
  const relay = new OutboxRelay({
    ...outbox.relay,
    policies,
    store,
    adapters,
    transaction,
    onError: (error, delivery) =>
      onError?.(error, {
        name: delivery ? `policy:${delivery.event.type}` : "outbox",
        input: delivery?.event,
      }),
  });
  return { eventRecorder, eventDispatcher: { dispatch: () => relay.wake() }, relay };
}

function createSessionCommands(
  { session, sessionCommands }: Pick<ServeOptions, "session" | "sessionCommands">,
  operations: LoadedContexts["operations"],
): SessionCommands | undefined {
  if (!sessionCommands) {
    return undefined;
  }
  if (!session) {
    throw new Error("serve() option sessionCommands requires a session.");
  }
  return new SessionCommands(session, sessionCommands, operations);
}

interface RequestHandlers<TView> {
  readonly routes: readonly Route[];
  readonly failureResponder: FailureResponder<TView>;
}

function createRequestHandlers<TView>(
  { operations, pages }: LoadedContexts,
  options: ServeOptions<TView>,
  { eventDispatcher, eventRecorder }: EventDelivery,
): RequestHandlers<TView> {
  const { adapters, session, transaction, onError } = options;
  const authenticate =
    options.authenticate ?? (session ? authenticateWithSession(session) : undefined);

  const operationExecutor = new OperationExecutor({
    operations,
    adapters,
    authenticate,
    transaction,
    eventDispatcher,
    eventRecorder,
    idempotency: options.idempotency,
    onError,
  });
  const pageExecutor = new PageExecutor<TView>({
    pages,
    adapters,
    authenticate,
    templateLoader: fileTemplateLoader,
    templateRenderer: options.templateRenderer ?? new HtmlTemplateRenderer(),
    renderer: options.renderer,
    onError,
  });

  const failureResponder = new FailureResponder(pageExecutor, pages, options.errorPage);

  const routes = [
    ...(options.schema
      ? [
          new SchemaRoute(buildSchemaDocument(operations), {
            access: options.schema.access,
            authenticate,
          }),
        ]
      : []),
    new PublicFileRoute(options.publicDir),
    new PageRoute(pages, pageExecutor, { failureResponder, session }),
    new RpcRoute(operations, operationExecutor, {
      maxBodyBytes: options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
      failureResponder,
      session,
      sessionCommands: createSessionCommands(options, operations),
    }),
  ];
  return { routes, failureResponder };
}

/** Accepts the origin form (`/path`) and the absolute form that proxies send. */
function parseRequestUrl(target: string): URL | null {
  const absoluteUrl = target.startsWith("/") ? `http://localhost${target}` : target;
  return URL.canParse(absoluteUrl) ? new URL(absoluteUrl) : null;
}

/** Node leaves out the body of a response to `HEAD`. */
function toRouteMethod(method = "GET"): string {
  return method === "HEAD" ? "GET" : method;
}

function createHttpServer<TView>(
  { routes, failureResponder }: RequestHandlers<TView>,
  onError: ServeOptions["onError"],
): Server {
  return createServer(async (req, res) => {
    let name = "";
    try {
      const url = parseRequestUrl(req.url ?? "/");
      if (!url) {
        sendJson(res, 400, builtinFailure("invalidInput"));
        return;
      }
      for (const route of routes) {
        const match = route.match(toRouteMethod(req.method), url);
        if (match) {
          name = match.name;
          await match.respond(req, res);
          return;
        }
      }
      await failureResponder.send(req, res, 404, builtinFailure("notFound"));
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, PAYLOAD_TOO_LARGE, { ok: false, error: "payloadTooLarge" });
        return;
      }
      onError?.(error, { name, input: undefined, headers: req.headers });
      sendJson(res, 500, builtinFailure("internal"));
    }
  });
}

function listen(server: Server, port: number, hostname: string): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, hostname, () => {
      server.off("error", rejectListen);
      resolveListen((server.address() as AddressInfo).port);
    });
  });
}

/** Starts a `node:http` server for the operations, pages, and policies in `contexts`. */
export async function serve<TView = unknown>(
  options: ServeOptions<TView>,
): Promise<FuchsiaServer> {
  const contexts =
    typeof options.contexts === "string"
      ? await loadContexts(options.contexts)
      : { ...NO_CONTEXTS, ...options.contexts };
  for (const { template } of Object.values(contexts.pages)) {
    if (template !== undefined) {
      resolveTemplatePath(template);
    }
  }

  const eventDelivery = createEventDelivery(contexts.policies, options);
  const server = createHttpServer(
    createRequestHandlers(contexts, options, eventDelivery),
    options.onError,
  );
  const hostname = options.hostname ?? DEFAULT_HOSTNAME;
  const port = await listen(server, options.port ?? DEFAULT_PORT, hostname);
  eventDelivery.relay?.start();

  return {
    port,
    url: `http://${hostname}:${port}`,
    server,
    async close() {
      try {
        await new Promise<void>((resolveClose, rejectClose) => {
          server.close((error) => (error ? rejectClose(error) : resolveClose()));
        });
      } finally {
        await eventDelivery.relay?.stop();
      }
    },
  };
}

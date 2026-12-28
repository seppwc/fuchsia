import { app as defineApp, type App, type AppOptions, type AppParts } from "../../composition/app";
import { createEventDelivery, type EventDelivery } from "../../composition/event-delivery";
import { OperationExecutor } from "../../application/operations/operation-executor";
import { buildSchemaDocument } from "../../application/operations/schema-document";
import { builtinFailure } from "../../application/outcome";
import { PageExecutor } from "../../application/pages/page-executor";
import { resolveContexts, type LoadedContexts } from "../../node/context-loader";
import { fileTemplateLoader, resolveTemplatePath } from "../../node/template-file";
import { HtmlTemplateRenderer } from "../../template/html-renderer";
import type { HttpRequest, HttpResponse, RequestHandler } from "../http-message";
import { PayloadTooLargeError } from "../requests/request-body";
import { FailureResponder } from "../responses/failure-responder";
import { jsonResponse } from "../responses/responses";
import { PageRoute } from "../routes/page-route";
import { PublicFileRoute } from "../routes/public-file-route";
import type { Route } from "../routes/route";
import { RpcRoute } from "../routes/rpc-route";
import { SchemaRoute } from "../routes/schema-route";
import { authenticateWithSession } from "../session/session-authentication";
import { SessionCommands } from "../session/session-commands";

const DEFAULT_MAX_BODY_BYTES = 1_048_576;
const PAYLOAD_TOO_LARGE = 413;

export type OnError = AppOptions["onError"];

interface RoutedApp<TView> {
  readonly routes: readonly Route[];
  readonly failureResponder: FailureResponder<TView>;
  readonly onError: OnError;
}

export function internalErrorResponse(): HttpResponse {
  return jsonResponse(500, builtinFailure("internal"));
}

/** Accepts the origin form (`/path`) and the absolute form that proxies send. */
function parseRequestUrl(target: string): URL | null {
  const absoluteUrl = target.startsWith("/") ? `http://localhost${target}` : target;
  return URL.canParse(absoluteUrl) ? new URL(absoluteUrl) : null;
}

function assertTemplatePaths(pages: LoadedContexts["pages"]): void {
  for (const { template } of Object.values(pages)) {
    if (template !== undefined) {
      resolveTemplatePath(template);
    }
  }
}

function routeApp<TView>(
  { operations, pages }: LoadedContexts,
  app: App<TView>,
  { eventDispatcher, eventRecorder }: EventDelivery,
): RoutedApp<TView> {
  const { adapters, session, transaction, onError } = app;
  const authenticate = app.authenticate ?? (session ? authenticateWithSession(session) : undefined);

  const operationExecutor = new OperationExecutor({
    operations,
    adapters,
    authenticate,
    transaction,
    eventDispatcher,
    eventRecorder,
    idempotency: app.idempotency,
    onError,
  });
  const pageExecutor = new PageExecutor<TView>({
    pages,
    adapters,
    authenticate,
    templateLoader: fileTemplateLoader,
    templateRenderer: app.templateRenderer ?? new HtmlTemplateRenderer(),
    renderer: app.renderer,
    onError,
  });
  const failureResponder = new FailureResponder(pageExecutor, pages, app.errorPage);

  const routes = [
    ...(app.schema
      ? [
          new SchemaRoute(buildSchemaDocument(operations), {
            access: app.schema.access,
            authenticate,
          }),
        ]
      : []),
    new PublicFileRoute(app.publicDir),
    new PageRoute(pages, pageExecutor, { failureResponder, session }),
    new RpcRoute(operations, operationExecutor, {
      maxBodyBytes: app.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
      failureResponder,
      session,
      sessionCommands:
        session && app.sessionCommands
          ? new SessionCommands(session, app.sessionCommands)
          : undefined,
    }),
  ];
  return { routes, failureResponder, onError };
}

async function respond<TView>(
  { routes, failureResponder, onError }: RoutedApp<TView>,
  request: HttpRequest,
): Promise<HttpResponse> {
  let name = "";
  try {
    const url = parseRequestUrl(request.target);
    if (!url) {
      return jsonResponse(400, builtinFailure("invalidInput"));
    }
    const method = request.method === "HEAD" ? "GET" : request.method;
    for (const route of routes) {
      const match = route.match(method, url);
      if (match) {
        name = match.name;
        return await match.respond(request);
      }
    }
    return await failureResponder.respond(request, 404, builtinFailure("notFound"));
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return jsonResponse(PAYLOAD_TOO_LARGE, { ok: false, error: "payloadTooLarge" });
    }
    onError?.(error, { name, input: undefined, headers: request.headers });
    return internalErrorResponse();
  }
}

/** Handles requests for `contexts`, delivering events with `eventDelivery`. */
export function handleRequests<TView>(
  app: App<TView>,
  contexts: LoadedContexts,
  eventDelivery: EventDelivery,
): RequestHandler {
  assertTemplatePaths(contexts.pages);
  const routedApp = routeApp(contexts, app, eventDelivery);
  return (request) => respond(routedApp, request);
}

export function assertSessionCommands<TView>(
  { session, sessionCommands }: App<TView>,
  { operations }: LoadedContexts,
): void {
  if (session && sessionCommands) {
    new SessionCommands(session, sessionCommands).assertDefinedIn(operations);
  }
}

/**
 * Handles requests without a server, for runtimes that bring their own. It never
 * runs an outbox relay. `parts` replaces the contexts of the app with some of
 * them, which may leave out its `errorPage` and `sessionCommands`.
 */
export async function createRequestHandler<TView = unknown>(
  app: App<TView>,
  parts?: AppParts,
): Promise<RequestHandler> {
  const contexts = await resolveContexts(parts ?? app.contexts);
  if (!parts) {
    assertSessionCommands(app, contexts);
  }
  const hasErrorPage = app.errorPage !== undefined && contexts.pages[app.errorPage] !== undefined;
  const handledApp = defineApp({
    ...app,
    ...(parts && !hasErrorPage ? { errorPage: undefined } : {}),
    ...(app.outbox ? { outbox: { ...app.outbox, relay: false } } : {}),
  });
  return handleRequests(handledApp, contexts, createEventDelivery(contexts.policies, handledApp));
}

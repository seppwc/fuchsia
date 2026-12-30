import { app as defineApp, type App, type AppOptions } from "../../composition/app";
import { selectParts, type AppParts, type ServedDefinitions } from "../../composition/app-parts";
import { connectApp } from "../../composition/connect-app";
import { addPackages } from "../../composition/context-packages/add-packages";
import { createEventDelivery, type EventDelivery } from "../../composition/event-delivery";
import { OperationExecutor } from "../../application/operations/operation-executor";
import { builtinFailure } from "../../application/outcome";
import { PageExecutor } from "../../application/pages/page-executor";
import { readAppInfo, type AppInfo } from "../../node/app-info";
import { resolveDefinitions, type LoadedContexts } from "../../node/context-loader";
import { fileTemplateLoader, resolveTemplatePath } from "../../node/template-file";
import { HtmlTemplateRenderer } from "../../template/html-renderer";
import { withCors } from "../cors/cors";
import { HealthChecks } from "../health/health-checks";
import type { HttpResponse, RequestHandler } from "../http-message";
import { buildOpenApiDocument } from "../openapi/openapi-document";
import { OpenApiRoute } from "../openapi/openapi-route";
import {
  checkRateLimit,
  RATE_LIMITED,
  TOO_MANY_REQUESTS,
  withRetryAfter,
  type RateLimit,
} from "../rate-limit/rate-limit";
import { receiveRequest, REQUEST_ID_HEADER, type ReceivedRequest } from "../requests/received-request";
import { PayloadTooLargeError } from "../requests/request-body";
import { parseRequestUrl } from "../requests/request-url";
import { FailureResponder } from "../responses/failure-responder";
import { jsonResponse } from "../responses/responses";
import { PageRoute } from "../routes/page-route";
import { PublicFileRoute } from "../routes/public-file-route";
import type { Route } from "../routes/route";
import { RpcRoute } from "../routes/rpc-route";
import { resolveSecurityHeaders } from "../security-headers/security-headers";
import { authenticateWithSession } from "../session/session-authentication";
import { SessionCommands } from "../session/session-commands";

const DEFAULT_MAX_BODY_BYTES = 1_048_576;
const PAYLOAD_TOO_LARGE = 413;

export type OnError = AppOptions["onError"];

interface RoutedApp<TView> {
  readonly routes: readonly Route[];
  readonly failureResponder: FailureResponder<TView>;
  readonly rateLimit?: RateLimit;
  readonly onError: OnError;
}

export function internalErrorResponse(): HttpResponse {
  return jsonResponse(500, builtinFailure("internal"));
}

function assertTemplatePaths(pages: LoadedContexts["pages"]): void {
  for (const { template } of Object.values(pages)) {
    if (template !== undefined) {
      resolveTemplatePath(template);
    }
  }
}

/** The `package.json` is that of the directory in which the app was started. */
function resolveAppInfo({ name, version }: Partial<AppInfo>): AppInfo {
  if (name !== undefined && version !== undefined) {
    return { name, version };
  }
  const packageInfo = readAppInfo(process.cwd());
  return { name: name ?? packageInfo.name, version: version ?? packageInfo.version };
}

/** Only `served` has URLs. The other definitions can still be used, such as the error page. */
function routeApp<TView>(
  { operations, pages }: LoadedContexts,
  served: ServedDefinitions,
  app: App<TView>,
  { eventDispatcher, eventRecorder }: EventDelivery,
): RoutedApp<TView> {
  const { adapters, session, transaction, onActivity, tracing, onError } = app;
  const authenticate = app.authenticate ?? (session ? authenticateWithSession(session) : undefined);

  const operationExecutor = new OperationExecutor({
    operations,
    adapters,
    authenticate,
    transaction,
    eventDispatcher,
    eventRecorder,
    idempotency: app.idempotency,
    onActivity,
    tracing,
    onError,
  });
  const pageExecutor = new PageExecutor<TView>({
    pages,
    adapters,
    authenticate,
    templateLoader: fileTemplateLoader,
    templateRenderer: app.templateRenderer ?? new HtmlTemplateRenderer(),
    renderer: app.renderer,
    onActivity,
    tracing,
    onError,
  });
  const failureResponder = new FailureResponder(pageExecutor, pages, app.errorPage);

  const sessionCommands =
    session && app.sessionCommands
      ? new SessionCommands(session, app.sessionCommands, operations)
      : undefined;

  const routes = [
    ...(app.openapi
      ? [
          new OpenApiRoute(buildOpenApiDocument(served.operations, resolveAppInfo(app.openapi)), {
            access: app.openapi.access,
            ui: app.openapi.ui,
            authenticate,
            session,
          }),
        ]
      : []),
    new PublicFileRoute(app.publicDir),
    new PageRoute(served.pages, pageExecutor, { failureResponder, session }),
    new RpcRoute(served.operations, operationExecutor, {
      maxBodyBytes: app.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES,
      failureResponder,
      session,
      sessionCommands,
    }),
  ];
  return { routes, failureResponder, rateLimit: app.rateLimit, onError };
}

async function respond<TView>(
  { routes, failureResponder, rateLimit, onError }: RoutedApp<TView>,
  request: ReceivedRequest,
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
        const exceeded = rateLimit && (await checkRateLimit(rateLimit, name, request));
        if (exceeded) {
          return withRetryAfter(
            await failureResponder.respond(request, TOO_MANY_REQUESTS, RATE_LIMITED),
            exceeded,
          );
        }
        return await match.respond(request);
      }
    }
    return await failureResponder.respond(request, 404, builtinFailure("notFound"));
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return jsonResponse(PAYLOAD_TOO_LARGE, { ok: false, error: "payloadTooLarge" });
    }
    onError?.(error, { name, input: undefined, headers: request.headers, ...request.context });
    return internalErrorResponse();
  }
}

/** Handles requests for `served`, delivering events with `eventDelivery`. */
export function handleRequests<TView>(
  app: App<TView>,
  contexts: LoadedContexts,
  eventDelivery: EventDelivery,
  served: ServedDefinitions = contexts,
): RequestHandler {
  assertTemplatePaths(contexts.pages);
  const routedApp = routeApp(contexts, served, app, eventDelivery);
  const securityHeaders = resolveSecurityHeaders(app.securityHeaders);
  const handle: RequestHandler = async (request) => {
    const received = receiveRequest(request, app.requestTimeoutMs);
    const { headers, ...response } = await respond(routedApp, received);
    return {
      ...response,
      headers: {
        ...securityHeaders,
        ...headers,
        [REQUEST_ID_HEADER]: received.context.requestId,
      },
    };
  };
  return app.cors ? withCors(handle, app.cors) : handle;
}

/**
 * Handles requests without a server, for runtimes that bring their own. It never
 * runs an outbox relay. With `parts`, it only serves those parts of the app.
 */
export async function createRequestHandler<TView = unknown>(
  definedApp: App<TView>,
  parts?: AppParts,
): Promise<RequestHandler> {
  const contexts = await addPackages(await resolveDefinitions(definedApp), definedApp.packages);
  const app = await connectApp(definedApp, contexts);
  const handledApp = app.outbox
    ? defineApp({ ...app, outbox: { ...app.outbox, relay: false } })
    : app;
  const handle = handleRequests(
    handledApp,
    contexts,
    createEventDelivery(contexts, handledApp),
    parts && selectParts(contexts, parts),
  );
  return app.health ? new HealthChecks(app.health, app.onError).wrap(handle) : handle;
}

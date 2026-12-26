import { OperationExecutor } from "../../application/operations/operation-executor";
import { buildSchemaDocument } from "../../application/operations/schema-document";
import { PageExecutor } from "../../application/pages/page-executor";
import type { LoadedContexts } from "../../node/context-loader";
import { fileTemplateLoader } from "../../node/template-file";
import { HtmlTemplateRenderer } from "../../template/html-renderer";
import { FailureResponder } from "../responses/failure-responder";
import { PageRoute } from "../routes/page-route";
import { PublicFileRoute } from "../routes/public-file-route";
import type { Route } from "../routes/route";
import { RpcRoute } from "../routes/rpc-route";
import { SchemaRoute } from "../routes/schema-route";
import { authenticateWithSession } from "../session/session-authentication";
import { SessionCommands } from "../session/session-commands";
import type { EventDelivery } from "./event-delivery";
import type { ServeOptions } from "./serve-options";

const DEFAULT_MAX_BODY_BYTES = 1_048_576;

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

export interface RequestHandlers<TView> {
  readonly routes: readonly Route[];
  readonly failureResponder: FailureResponder<TView>;
}

export function createRequestHandlers<TView>(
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

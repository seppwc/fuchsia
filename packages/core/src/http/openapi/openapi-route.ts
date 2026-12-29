import { basename, dirname } from "node:path";
import { evaluateOperationAccess } from "../../application/access/access";
import { assertRoleAccess, type GuardAccess } from "../../application/access/guard";
import type { Authenticate } from "../../application/entry-point";
import { builtinFailure } from "../../application/outcome";
import type { HttpResponse, RequestHeaders } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";
import { readPublicFile } from "../responses/public-files";
import { failureResponse, htmlResponse, jsonResponse, NOT_CACHED } from "../responses/responses";
import { withRevalidation } from "../responses/revalidation";
import type { Route, RouteMatch } from "../routes/route";
import { issueCsrfToken } from "../session/csrf";
import type { SessionStore } from "../session/session-store";
import type { OpenApiDocument } from "./openapi-document";
import type { OpenApiUi } from "./openapi-ui";

const DOCUMENT_PATH = "/openapi.json";
const PAGE_PATH = "/openapi";
const ASSETS_PREFIX = `${PAGE_PATH}/`;
const ROUTE_NAME = "openapi";

type Respond = (headers: RequestHeaders) => Promise<HttpResponse> | HttpResponse;

function findAsset(ui: OpenApiUi | undefined, file: string): string | undefined {
  return ui && Object.hasOwn(ui.assets, file) ? ui.assets[file] : undefined;
}

async function respondWithFile(path: string, headers: RequestHeaders): Promise<HttpResponse> {
  return withRevalidation(await readPublicFile(basename(path), dirname(path)), headers);
}

export interface OpenApiRouteOptions {
  readonly access: GuardAccess;
  readonly authenticate?: Authenticate;
  readonly ui?: OpenApiUi;
  readonly session?: SessionStore;
}

/** `GET /openapi.json`, and `/openapi` if there is a `ui`, for the callers that `access` allows. */
export class OpenApiRoute implements Route {
  constructor(
    private readonly openApiDocument: OpenApiDocument,
    private readonly options: OpenApiRouteOptions,
  ) {
    assertRoleAccess("App option openapi", options.access);
  }

  match(method: string, { pathname }: URL): RouteMatch | null {
    const respond = method === "GET" ? this.findResponse(pathname) : null;
    return respond && {
      name: ROUTE_NAME,
      respond: (request) => this.respondIfAllowed(request, respond),
    };
  }

  private findResponse(pathname: string): Respond | null {
    if (pathname === DOCUMENT_PATH) {
      return () => jsonResponse(200, this.openApiDocument);
    }
    const { ui, session } = this.options;
    if (ui && pathname === PAGE_PATH) {
      const { title } = this.openApiDocument.info;
      return (headers) => {
        const csrfToken = issueCsrfToken(session, headers);
        return htmlResponse(200, ui.renderPage({ title, csrfToken }), NOT_CACHED);
      };
    }
    const assetPath = pathname.startsWith(ASSETS_PREFIX)
      ? findAsset(ui, pathname.slice(ASSETS_PREFIX.length))
      : undefined;
    return assetPath === undefined ? null : (headers) => respondWithFile(assetPath, headers);
  }

  private async respondIfAllowed(
    { headers, context }: ReceivedRequest,
    respond: Respond,
  ): Promise<HttpResponse> {
    const { access, authenticate } = this.options;
    const actor =
      (await authenticate?.({ name: ROUTE_NAME, input: undefined, headers, ...context })) ?? null;
    const evaluation = evaluateOperationAccess(access, actor);
    return evaluation.allowed
      ? respond(headers)
      : failureResponse(builtinFailure(evaluation.reason));
  }
}

import { evaluateOperationAccess } from "../../application/access/access";
import { assertRoleAccess, type GuardAccess } from "../../application/access/guard";
import type { Authenticate } from "../../application/entry-point";
import { builtinFailure } from "../../application/outcome";
import type { HttpResponse } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";
import { failureResponse, jsonResponse } from "../responses/responses";
import type { Route, RouteMatch } from "../routes/route";
import type { OpenApiDocument } from "./openapi-document";

const OPENAPI_PATH = "/openapi.json";
const ROUTE_NAME = "openapi";

export interface OpenApiRouteOptions {
  readonly access: GuardAccess;
  readonly authenticate?: Authenticate;
}

/** `GET /openapi.json`, for the callers that `access` allows. */
export class OpenApiRoute implements Route {
  constructor(
    private readonly openApiDocument: OpenApiDocument,
    private readonly options: OpenApiRouteOptions,
  ) {
    assertRoleAccess("App option openapi", options.access);
  }

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "GET" || url.pathname !== OPENAPI_PATH) {
      return null;
    }
    return { name: ROUTE_NAME, respond: (request) => this.respond(request) };
  }

  private async respond({ headers, context }: ReceivedRequest): Promise<HttpResponse> {
    const { access, authenticate } = this.options;
    const actor =
      (await authenticate?.({ name: ROUTE_NAME, input: undefined, headers, ...context })) ?? null;
    const evaluation = evaluateOperationAccess(access, actor);
    if (!evaluation.allowed) {
      return failureResponse(builtinFailure(evaluation.reason));
    }
    return jsonResponse(200, this.openApiDocument);
  }
}

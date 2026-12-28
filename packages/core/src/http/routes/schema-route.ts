import { evaluateOperationAccess } from "../../application/access/access";
import { assertRoleAccess, type GuardAccess } from "../../application/access/guard";
import type { Authenticate } from "../../application/entry-point";
import { builtinFailure } from "../../application/outcome";
import type { SchemaDocument } from "../../schema/type-ir";
import type { HttpResponse } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";
import { failureResponse, jsonResponse } from "../responses/responses";
import type { Route, RouteMatch } from "./route";

export interface SchemaRouteOptions {
  readonly access: GuardAccess;
  readonly authenticate?: Authenticate;
}

/** `GET /schema`, for the callers that `access` allows. */
export class SchemaRoute implements Route {
  constructor(
    private readonly schemaDocument: SchemaDocument,
    private readonly options: SchemaRouteOptions,
  ) {
    assertRoleAccess("App option schema", options.access);
  }

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "GET" || url.pathname !== "/schema") {
      return null;
    }
    return { name: "schema", respond: (request) => this.respond(request) };
  }

  private async respond({ headers, context }: ReceivedRequest): Promise<HttpResponse> {
    const { access, authenticate } = this.options;
    const actor =
      (await authenticate?.({ name: "schema", input: undefined, headers, ...context })) ?? null;
    const evaluation = evaluateOperationAccess(access, actor);
    if (!evaluation.allowed) {
      return failureResponse(builtinFailure(evaluation.reason));
    }
    return jsonResponse(200, this.schemaDocument);
  }
}

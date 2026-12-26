import type { IncomingMessage, ServerResponse } from "node:http";
import { evaluateOperationAccess } from "../../application/access/access";
import { assertRoleAccess, type GuardAccess } from "../../application/access/guard";
import type { Authenticate } from "../../application/entry-point";
import { builtinFailure } from "../../application/outcome";
import type { SchemaDocument } from "../../schema/type-ir";
import { sendFailure, sendJson } from "../responses/responses";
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
    assertRoleAccess("serve() option schema", options.access);
  }

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "GET" || url.pathname !== "/schema") {
      return null;
    }
    return { name: "schema", respond: (req, res) => this.respond(req, res) };
  }

  private async respond(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { access, authenticate } = this.options;
    const actor =
      (await authenticate?.({ name: "schema", input: undefined, headers: req.headers })) ?? null;
    const evaluation = evaluateOperationAccess(access, actor);
    if (!evaluation.allowed) {
      sendFailure(res, builtinFailure(evaluation.reason));
      return;
    }
    sendJson(res, 200, this.schemaDocument);
  }
}

import type { IncomingMessage, ServerResponse } from "node:http";
import type { OperationDefinition } from "../../application/operations/operation";
import type { OperationExecutor } from "../../application/operations/operation-executor";
import { builtinFailure } from "../../application/outcome";
import type { OperationMethod } from "../../schema/type-ir";
import { parseSearchParamsInput, withEmptyArrays } from "../requests/query-input";
import { readRequestBody } from "../requests/request-body";
import { isFormUrlEncoded, parseForm, parseJson, readIdempotencyKey } from "../requests/rpc-input";
import type { FailureResponder } from "../responses/failure-responder";
import { resolveFormRedirectLocation } from "../responses/form-redirect";
import {
  httpStatusOf,
  NOT_CACHED,
  sendFailure,
  sendJson,
  sendRedirect,
} from "../responses/responses";
import { verifyCookieCsrf } from "../session/csrf";
import type { SessionCommands } from "../session/session-commands";
import type { SessionStore } from "../session/session-store";
import type { Route, RouteMatch } from "./route";

const RPC_PREFIX = "/rpc/";
const METHOD_NOT_ALLOWED = 405;
const ALLOW_HEADER: Readonly<Record<OperationMethod, string>> = { GET: "GET, HEAD", POST: "POST" };

/**
 * `/rpc/<context>.<operation>`. A `GET` has its input in the query string, and
 * a `POST` has it in a JSON or form body.
 */
export class RpcRoute<TView> implements Route {
  private readonly operations: ReadonlyMap<string, OperationDefinition>;

  constructor(
    operations: Readonly<Record<string, OperationDefinition>>,
    private readonly executor: OperationExecutor,
    private readonly options: {
      readonly maxBodyBytes: number;
      readonly failureResponder: FailureResponder<TView>;
      readonly session?: SessionStore;
      readonly sessionCommands?: SessionCommands;
    },
  ) {
    this.operations = new Map(Object.entries(operations));
  }

  match(method: string, url: URL): RouteMatch | null {
    if ((method !== "GET" && method !== "POST") || !url.pathname.startsWith(RPC_PREFIX)) {
      return null;
    }
    const name = url.pathname.slice(RPC_PREFIX.length);
    const operation = this.operations.get(name);
    return {
      name,
      respond: (req, res) => {
        if (!operation) {
          sendFailure(res, builtinFailure("notFound"));
          return;
        }
        if (operation.sunset !== undefined) {
          res.setHeader("sunset", new Date(operation.sunset).toUTCString());
        }
        if (operation.method !== method) {
          sendJson(
            res,
            METHOD_NOT_ALLOWED,
            { ok: false, error: "methodNotAllowed" },
            { allow: ALLOW_HEADER[operation.method] },
          );
          return;
        }
        return method === "GET"
          ? this.respondToGet(name, operation, url, req, res)
          : this.respondToPost(name, operation, url, req, res);
      },
    };
  }

  private async respondToGet(
    name: string,
    operation: OperationDefinition,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const outcome = await this.executor.execute({
      name,
      input: withEmptyArrays(
        parseSearchParamsInput(url.searchParams, operation.input.toIr()),
        operation.input.toIr(),
      ),
      headers: req.headers,
    });
    sendJson(res, httpStatusOf(outcome), outcome, NOT_CACHED);
  }

  private async respondToPost(
    name: string,
    operation: OperationDefinition,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const body = await readRequestBody(req, this.options.maxBodyBytes);
    const isForm = isFormUrlEncoded(req.headers["content-type"]);
    const parsed = isForm ? parseForm(body, operation) : parseJson(body);
    if (!parsed) {
      sendInvalidJson(res);
      return;
    }

    const { failureResponder, session, sessionCommands } = this.options;
    const isForged =
      sessionCommands?.isForgedSignIn(name, req.headers) ||
      (operation.kind === "command" &&
        session &&
        !verifyCookieCsrf(session, req.headers, parsed.csrfToken));
    const outcome = isForged
      ? builtinFailure("forbidden")
      : await this.executor.execute({
          name,
          input: parsed.input,
          headers: req.headers,
          idempotencyKey: readIdempotencyKey(req),
        });

    const sessionCookie = sessionCommands?.cookieAfter(name, outcome);
    if (sessionCookie) {
      res.setHeader("set-cookie", sessionCookie);
    }
    if (!isForm) {
      sendJson(res, httpStatusOf(outcome), outcome);
      return;
    }
    const redirectLocation = resolveFormRedirectLocation(url, req.headers.referer, outcome);
    if (redirectLocation) {
      sendRedirect(res, redirectLocation);
    } else if (outcome.ok) {
      sendJson(res, 200, outcome);
    } else {
      await failureResponder.send(req, res, httpStatusOf(outcome), outcome);
    }
  }
}

function sendInvalidJson(res: ServerResponse): void {
  const issue = { path: [], code: "invalid_json", message: "Invalid JSON input" };
  sendFailure(res, builtinFailure("invalidInput", { issues: [issue] }));
}

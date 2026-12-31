import type { OperationDefinition } from "../../application/operations/operation";
import type { OperationExecutor } from "../../application/operations/operation-executor";
import { builtinFailure, type OperationOutcome } from "../../application/outcome";
import type { OperationMethod } from "../../application/operations/operation-method";
import { readHeader, type HttpResponse } from "../http-message";
import { parseSearchParamsInput, withEmptyArrays } from "../requests/query-input";
import type { ReceivedRequest } from "../requests/received-request";
import { readRequestBody } from "../requests/request-body";
import { isFormUrlEncoded, parseForm, parseJson } from "../requests/rpc-input";
import type { FailureResponder } from "../responses/failure-responder";
import { resolveFormRedirectLocation } from "../responses/form-redirect";
import {
  failureResponse,
  httpStatusOf,
  jsonResponse,
  NOT_CACHED,
  redirectResponse,
} from "../responses/responses";
import { verifyCookieCsrf } from "../session/csrf";
import type { SessionCommands } from "../session/session-commands";
import type { SessionStore } from "../session/session-store";
import type { Route, RouteMatch } from "./route";

export const RPC_PREFIX = "/rpc/";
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
    this.operations = new Map(
      Object.entries(operations).filter(([, { access }]) => access !== "internal"),
    );
  }

  match(method: string, url: URL): RouteMatch | null {
    if ((method !== "GET" && method !== "POST") || !url.pathname.startsWith(RPC_PREFIX)) {
      return null;
    }
    const name = url.pathname.slice(RPC_PREFIX.length);
    const operation = this.operations.get(name);
    return {
      name,
      respond: async (request) => {
        if (!operation) {
          return failureResponse(builtinFailure("notFound"));
        }
        const response = await this.respond(name, operation, url, method, request);
        return operation.sunset === undefined
          ? response
          : withHeader(response, "sunset", new Date(operation.sunset).toUTCString());
      },
    };
  }

  private respond(
    name: string,
    operation: OperationDefinition,
    url: URL,
    method: OperationMethod,
    request: ReceivedRequest,
  ): Promise<HttpResponse> | HttpResponse {
    if (operation.method !== method) {
      return jsonResponse(
        METHOD_NOT_ALLOWED,
        { ok: false, error: "methodNotAllowed" },
        { allow: ALLOW_HEADER[operation.method] },
      );
    }
    return method === "GET"
      ? this.respondToGet(name, operation, url, request)
      : this.respondToPost(name, operation, url, request);
  }

  private async respondToGet(
    name: string,
    operation: OperationDefinition,
    url: URL,
    request: ReceivedRequest,
  ): Promise<HttpResponse> {
    const outcome = await this.executor.execute({
      name,
      input: withEmptyArrays(
        parseSearchParamsInput(url.searchParams, operation.schema.input.toIr()),
        operation.schema.input.toIr(),
      ),
      headers: request.headers,
      ...request.context,
    });
    return jsonResponse(httpStatusOf(outcome), outcome, NOT_CACHED);
  }

  private async respondToPost(
    name: string,
    operation: OperationDefinition,
    url: URL,
    request: ReceivedRequest,
  ): Promise<HttpResponse> {
    const body = await readRequestBody(request.body, this.options.maxBodyBytes);
    const isForm = isFormUrlEncoded(readHeader(request.headers, "content-type"));
    const parsed = isForm ? parseForm(body, operation) : parseJson(body);
    if (!parsed) {
      return invalidJsonResponse();
    }

    const { session, sessionCommands } = this.options;
    const isForged =
      sessionCommands?.isForgedSignIn(name, request.headers) ||
      (operation.kind === "command" &&
        session &&
        !verifyCookieCsrf(session, request.headers, parsed.csrfToken));
    const outcome = isForged
      ? builtinFailure("forbidden")
      : await this.executor.execute({
          name,
          input: parsed.input,
          headers: request.headers,
          idempotencyKey: readHeader(request.headers, "idempotency-key"),
          ...request.context,
        });

    const response = isForm
      ? await this.respondToForm(url, request, outcome)
      : jsonResponse(httpStatusOf(outcome), outcome);
    const sessionCookie = sessionCommands?.cookieAfter(name, outcome);
    return sessionCookie ? withHeader(response, "set-cookie", sessionCookie) : response;
  }

  private respondToForm(
    url: URL,
    request: ReceivedRequest,
    outcome: OperationOutcome,
  ): Promise<HttpResponse> | HttpResponse {
    const redirectLocation = resolveFormRedirectLocation(
      url,
      readHeader(request.headers, "referer"),
      outcome,
    );
    if (redirectLocation) {
      return redirectResponse(redirectLocation);
    }
    return outcome.ok
      ? jsonResponse(200, outcome)
      : this.options.failureResponder.respond(request, httpStatusOf(outcome), outcome);
  }
}

function withHeader(response: HttpResponse, name: string, value: string): HttpResponse {
  return { ...response, headers: { ...response.headers, [name]: value } };
}

function invalidJsonResponse(): HttpResponse {
  const issue = { path: [], code: "invalid_json", message: "Invalid JSON input" };
  return failureResponse(builtinFailure("invalidInput", { issues: [issue] }));
}

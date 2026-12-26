import type { IncomingMessage, ServerResponse } from "node:http";
import { ContextLayout } from "../layout/layout";
import type { Authenticate } from "../application/entry-point";
import { assertRoleAccess, type GuardAccess } from "../application/access/guard";
import { evaluateOperationAccess } from "../application/access/access";
import type { OperationDefinition } from "../application/operations/operation";
import type { OperationExecutor } from "../application/operations/operation-executor";
import { builtinFailure, type Failure } from "../application/outcome";
import { CSRF_FIELD, type PageDefinition } from "../application/pages/page";
import type { PageExecutor } from "../application/pages/page-executor";
import type { OperationMethod, SchemaDocument } from "../schema/type-ir";
import type { FailureResponder } from "./failure-responder";
import {
  isFormUrlEncoded,
  issueCsrfToken,
  resolveFormRedirectLocation,
  verifyCookieCsrf,
} from "./form-csrf";
import { servePublicFile } from "./public-files";
import { parseSearchParamsInput, withEmptyArrays } from "./query-input";
import { readRequestBody } from "./request-body";
import { httpStatusOf, sendHtml, sendJson, sendRedirect } from "./responses";
import type { SessionCommands } from "./session-commands";
import type { SessionStore } from "./session-csrf";

const RPC_PREFIX = "/rpc/";
const PUBLIC_PREFIX = "/public/";
const METHOD_NOT_ALLOWED = 405;
const ALLOW_HEADER: Readonly<Record<OperationMethod, string>> = { GET: "GET, HEAD", POST: "POST" };
/** For responses that can differ for each visitor. */
const NOT_CACHED = { "cache-control": "no-store" };

export interface RouteMatch {
  /** Identifies the request to `onError`. */
  readonly name: string;
  respond(req: IncomingMessage, res: ServerResponse): Promise<void> | void;
}

export interface Route {
  match(method: string, url: URL): RouteMatch | null;
}

function sendFailure(res: ServerResponse, failure: Failure): void {
  sendJson(res, httpStatusOf(failure), failure);
}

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

export class PublicFileRoute implements Route {
  constructor(private readonly publicDir: string | undefined) {}

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "GET" || !url.pathname.startsWith(PUBLIC_PREFIX)) {
      return null;
    }
    const subpath = url.pathname.slice(PUBLIC_PREFIX.length);
    return {
      name: "public",
      respond: (_req, res) => servePublicFile(res, subpath, this.publicDir),
    };
  }
}

/** `GET /<context>/<page>`, with the kebab-case names of the files. */
export class PageRoute<TView> implements Route {
  private readonly pages: ReadonlyMap<string, PageDefinition>;

  constructor(
    pages: Readonly<Record<string, PageDefinition>>,
    private readonly executor: PageExecutor<TView>,
    private readonly options: {
      readonly failureResponder: FailureResponder<TView>;
      readonly session?: SessionStore;
    },
  ) {
    this.pages = new Map(Object.entries(pages));
  }

  match(method: string, url: URL): RouteMatch | null {
    const [, contextSlug, pageSlug, ...rest] = url.pathname.split("/");
    if (method !== "GET" || rest.length > 0) {
      return null;
    }
    const name = ContextLayout.parsePagePath(
      `${contextSlug}/pages/${pageSlug}.page.ts`,
    )?.pageName;
    const definition = name === undefined ? undefined : this.pages.get(name);
    if (name === undefined || !definition) {
      return null;
    }
    return {
      name,
      respond: async (req, res) => {
        const { failureResponder, session } = this.options;
        const csrfToken = issueCsrfToken(session, req.headers);
        const outcome = await this.executor.execute(
          {
            name,
            input: parseSearchParamsInput(url.searchParams, definition.input.toIr()),
            headers: req.headers,
          },
          { csrfToken },
        );
        if (!outcome.ok) {
          await failureResponder.send(req, res, httpStatusOf(outcome), outcome);
          return;
        }
        sendHtml(res, 200, outcome.html, csrfToken === null ? {} : NOT_CACHED);
      },
    };
  }
}

interface RpcInput {
  readonly input: unknown;
  readonly csrfToken?: string;
}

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

function readIdempotencyKey(req: IncomingMessage): string | undefined {
  const header = req.headers["idempotency-key"];
  return Array.isArray(header) ? header.join(", ") : header;
}

function sendInvalidJson(res: ServerResponse): void {
  const issue = { path: [], code: "invalid_json", message: "Invalid JSON input" };
  sendFailure(res, builtinFailure("invalidInput", { issues: [issue] }));
}

function parseForm(
  body: string,
  operation: OperationDefinition,
): RpcInput {
  const params = new URLSearchParams(body);
  return {
    input: parseSearchParamsInput(
      params,
      operation.input.toIr(),
      new Set([CSRF_FIELD]),
    ),
    csrfToken: params.get(CSRF_FIELD) ?? undefined,
  };
}

/** Returns `null` for malformed JSON. Empty text is an empty input. */
function parseJson(text: string): RpcInput | null {
  if (text.trim() === "") {
    return { input: {} };
  }
  try {
    return { input: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
}

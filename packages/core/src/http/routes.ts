import type { IncomingMessage, ServerResponse } from "node:http";
import { ContextLayout } from "../application/layout";
import type { Authenticate } from "../application/entry-point";
import { assertRoleAccess, type GuardAccess } from "../application/guard";
import { evaluateOperationAccess, type OperationDefinition } from "../application/operation";
import type { OperationExecutor } from "../application/operation-executor";
import { builtinFailure, type Failure } from "../application/outcome";
import type { PageDefinition } from "../application/page";
import type { PageExecutor } from "../application/page-executor";
import type { SchemaDocument } from "../schema/type-ir";
import {
  isFormUrlEncoded,
  resolveFormRedirectLocation,
  verifyCookieCsrf,
} from "./form-csrf";
import { servePublicFile } from "./public-files";
import { parseSearchParamsInput } from "./query-input";
import { readRequestBody } from "./request-body";
import { httpStatusOf, sendHtml, sendJson, sendRedirect } from "./responses";
import type { SessionAuthReader } from "./session-csrf";

const RPC_PREFIX = "/rpc/";
const PUBLIC_PREFIX = "/public/";
const CSRF_FIELD = "_csrf";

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
        const outcome = await this.executor.execute({
          name,
          input: parseSearchParamsInput(
            url.searchParams,
            definition.input.toIr(),
          ),
          headers: req.headers,
        });
        if (outcome.ok) {
          sendHtml(res, outcome.html);
        } else {
          sendFailure(res, outcome);
        }
      },
    };
  }
}

interface RpcInput {
  readonly input: unknown;
  readonly csrfToken?: string;
}

/** `POST /rpc/<context>.<operation>`, with a JSON or form body. */
export class RpcRoute implements Route {
  private readonly operations: ReadonlyMap<string, OperationDefinition>;

  constructor(
    operations: Readonly<Record<string, OperationDefinition>>,
    private readonly executor: OperationExecutor,
    private readonly options: {
      readonly maxBodyBytes: number;
      readonly session?: SessionAuthReader;
    },
  ) {
    this.operations = new Map(Object.entries(operations));
  }

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "POST" || !url.pathname.startsWith(RPC_PREFIX)) {
      return null;
    }
    const name = url.pathname.slice(RPC_PREFIX.length);
    return { name, respond: (req, res) => this.respond(name, url, req, res) };
  }

  private async respond(
    name: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const operation = this.operations.get(name);
    const body = await readRequestBody(req, this.options.maxBodyBytes);
    const isForm = isFormUrlEncoded(req.headers["content-type"]);
    const parsed = isForm ? parseForm(body, operation) : parseJson(body);
    if (!parsed) {
      const issue = {
        path: [],
        code: "invalid_json",
        message: "Invalid JSON request body",
      };
      sendFailure(res, builtinFailure("invalidInput", { issues: [issue] }));
      return;
    }

    const { session } = this.options;
    if (
      operation?.kind === "command" &&
      session &&
      !verifyCookieCsrf(session, req.headers, parsed.csrfToken)
    ) {
      sendFailure(res, builtinFailure("forbidden"));
      return;
    }

    const outcome = await this.executor.execute({
      name,
      input: parsed.input,
      headers: req.headers,
    });
    const redirectLocation = isForm
      ? resolveFormRedirectLocation(url, req.headers.referer, outcome)
      : null;
    if (redirectLocation) {
      sendRedirect(res, redirectLocation);
      return;
    }
    sendJson(res, httpStatusOf(outcome), outcome);
  }
}

function parseForm(
  body: string,
  operation: OperationDefinition | undefined,
): RpcInput {
  const params = new URLSearchParams(body);
  return {
    input: parseSearchParamsInput(
      params,
      operation?.input.toIr(),
      new Set([CSRF_FIELD]),
    ),
    csrfToken: params.get(CSRF_FIELD) ?? undefined,
  };
}

/** Returns `null` for malformed JSON. An empty body is an empty input. */
function parseJson(body: string): RpcInput | null {
  if (body.trim() === "") {
    return { input: {} };
  }
  try {
    return { input: JSON.parse(body) as unknown };
  } catch {
    return null;
  }
}

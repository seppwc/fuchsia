/** The types of one operation, as `fuchsia rpc-types` writes them. */
export interface RpcOperationTypes {
  readonly input: unknown;
  readonly output: unknown;
  /** Payloads by error name. */
  readonly errors: Readonly<Record<string, unknown>>;
}

/** Operations by context and name. */
export type RpcApi = Readonly<Record<string, Readonly<Record<string, RpcOperationTypes>>>>;

/** Describes the operations of an app. `fuchsia rpc-types` writes it. */
export interface RpcApiDescription<Api extends RpcApi> {
  /** Only for type inference. It is never set. */
  readonly types?: Api;
  /** The names of the operations to call with `GET`. The others use `POST`. */
  readonly getOperations: readonly string[];
}

interface ValidationIssue {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

/** Failures that every operation can have, because the server reports them itself. */
type BuiltinFailure =
  | {
      readonly ok: false;
      readonly error: "invalidInput";
      readonly data: { readonly issues: readonly ValidationIssue[] };
    }
  | {
      readonly ok: false;
      readonly error:
        | "unauthenticated"
        | "forbidden"
        | "notFound"
        | "conflict"
        | "internal"
        | "payloadTooLarge"
        | "rateLimited"
        | "methodNotAllowed";
      readonly data?: undefined;
    };

export type RpcFailure<Errors> =
  | BuiltinFailure
  | {
      [Name in keyof Errors]: {
        readonly ok: false;
        readonly error: Name;
        readonly data: Errors[Name];
      };
    }[keyof Errors];

export type RpcOutcome<Operation extends RpcOperationTypes> =
  | { readonly ok: true; readonly data: Operation["output"] }
  | RpcFailure<Operation["errors"]>;

export interface RpcCallOptions {
  /**
   * Makes it safe to send a command again, for example after a timeout. Use a new
   * random key for each thing the user does, and the same one when repeating it.
   */
  readonly idempotencyKey?: string;
}

/** Call an operation as `client.<context>.<operation>(input)`. */
export type RpcClient<Api extends RpcApi> = {
  readonly [Context in keyof Api]: {
    readonly [Name in keyof Api[Context]]: (
      input: Api[Context][Name]["input"],
      options?: RpcCallOptions,
    ) => Promise<RpcOutcome<Api[Context][Name]>>;
  };
};

type RequestHeaders = Readonly<Record<string, string>>;

export interface RpcClientOptions<Api extends RpcApi> {
  readonly api: RpcApiDescription<Api>;
  /** Where the app is served, such as `https://api.example.com`. */
  readonly baseUrl: string;
  /** Sent with every call. Use a function for values that change, such as a token. */
  readonly headers?: RequestHeaders | (() => RequestHeaders | Promise<RequestHeaders>);
  /** Replaces the global `fetch`, for example to send cookies to another origin. */
  readonly fetch?: typeof globalThis.fetch;
}

/** Thrown when something other than a FuchsiaJS app answers, such as a proxy. */
export class RpcResponseError extends Error {
  readonly status: number;

  constructor(operationName: string, status: number) {
    super(`"${operationName}" got a response with status ${status} that is not an RPC outcome.`);
    this.name = "RpcResponseError";
    this.status = status;
  }
}

function isOutcome(body: unknown): body is RpcOutcome<RpcOperationTypes> {
  return (
    typeof body === "object" &&
    body !== null &&
    typeof (body as { ok?: unknown }).ok === "boolean"
  );
}

/** Arrays become repeated keys, and fields that are not set are left out. */
function toSearch(input: unknown): string {
  const params = new URLSearchParams();
  for (const [name, field] of Object.entries(input ?? {})) {
    for (const value of Array.isArray(field) ? field : [field]) {
      if (value !== undefined) {
        params.append(name, value instanceof Date ? value.toISOString() : String(value));
      }
    }
  }
  return params.size === 0 ? "" : `?${params}`;
}

function createRequest(
  url: string,
  method: "GET" | "POST",
  input: unknown,
  headers: RequestHeaders | undefined,
): [url: string, init: RequestInit] {
  if (method === "GET") {
    return [url + toSearch(input), { method, headers }];
  }
  return [
    url,
    {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(input),
    },
  ];
}

async function callOperation(
  options: RpcClientOptions<RpcApi>,
  operationName: string,
  input: unknown,
  { idempotencyKey }: RpcCallOptions = {},
): Promise<RpcOutcome<RpcOperationTypes>> {
  const { api, baseUrl, headers, fetch = globalThis.fetch } = options;
  const clientHeaders = typeof headers === "function" ? await headers() : headers;
  const response = await fetch(
    ...createRequest(
      `${baseUrl.replace(/\/+$/, "")}/rpc/${operationName}`,
      api.getOperations.includes(operationName) ? "GET" : "POST",
      input,
      idempotencyKey === undefined
        ? clientHeaders
        : { ...clientHeaders, "idempotency-key": idempotencyKey },
    ),
  );
  const body: unknown = await response.json().catch(() => null);
  if (!isOutcome(body)) {
    throw new RpcResponseError(operationName, response.status);
  }
  return body;
}

/** An object that creates its properties when they are read. */
function lazyObject(createProperty: (name: string) => unknown): object {
  return new Proxy(
    {},
    {
      // Without "then", awaiting the object does not mistake it for a promise.
      get: (_target, name) =>
        typeof name === "string" && name !== "then" ? createProperty(name) : undefined,
    },
  );
}

/**
 * Calls the operations of a FuchsiaJS app. The `createClient()` that
 * `fuchsia rpc-types` writes calls this with the right `api`.
 * A failure is returned, not thrown. A call rejects only if there is no outcome.
 */
export function createRpcClient<Api extends RpcApi>(
  options: RpcClientOptions<Api>,
): RpcClient<Api> {
  return lazyObject((context) =>
    lazyObject(
      (operation) => (input: unknown, callOptions?: RpcCallOptions) =>
        callOperation(options, `${context}.${operation}`, input, callOptions),
    ),
  ) as RpcClient<Api>;
}

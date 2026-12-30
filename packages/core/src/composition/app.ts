import type { GuardAccess } from "../application/access/guard";
import type { Authenticate, EntryPointCall } from "../application/entry-point";
import type { EventDispatcherPort } from "../application/events/event-ports";
import { logError } from "../application/error-log";
import type { ActivityHooks } from "../application/activity";
import type { OutboxStore } from "../application/events/outbox";
import type { RelaySettings } from "../application/events/outbox-relay";
import type { SagaStore } from "../application/sagas/saga-store";
import type { IdempotencyStore } from "../application/operations/idempotency";
import type { Renderer, TemplateRenderer } from "../application/pages/page";
import { assertOneAdapterPerPort } from "../application/ports/adapter-registry";
import type { PortAdapter, PortKind } from "../application/ports/ports";
import type { TransactionPort } from "../application/transaction";
import { assertCorsOrigins, type CorsOptions } from "../http/cors/cors";
import type { HealthOptions } from "../http/health/health-checks";
import type { OpenApiUi } from "../http/openapi/openapi-ui";
import type { RateLimit } from "../http/rate-limit/rate-limit";
import {
  resolveSecurityHeaders,
  type SecurityHeaders,
} from "../http/security-headers/security-headers";
import type { SessionCommandNames } from "../http/session/session-commands";
import type { SessionStore } from "../http/session/session-store";
import type { AppInfo } from "../node/app-info";
import type { AdapterFile } from "../node/adapter-loader";
import type { LoadedContexts } from "../node/context-loader";
import type { PackagedContext } from "./context-packages/context-package";

export interface OutboxOptions {
  readonly store: OutboxStore;
  /** `false` if another process runs an `OutboxRelay`. */
  readonly relay?: RelaySettings | false;
}

export interface OpenApiOptions extends Partial<AppInfo> {
  readonly access: GuardAccess;
  /** Shows the document at `/openapi`, such as `explorer()` from `@fuchsiajs/explorer`. */
  readonly ui?: OpenApiUi;
}

/** Contexts that are already loaded, as in the manifest that `fuchsia build` generates. */
export interface AppContexts extends Partial<LoadedContexts> {
  /** The exports of each `adapters/<name>.adapter.ts` file. */
  readonly adapterFiles?: readonly AdapterFile[];
}

export interface AppOptions<TView = unknown> extends ActivityHooks {
  /** The `file:` URL of the contexts directory, or contexts that are already loaded. */
  readonly contexts: URL | AppContexts;
  /** Contexts from packages: `billing({ name: "billing", options, adapters })`. */
  readonly packages?: readonly PackagedContext[];
  /**
   * The `file:` URL of the directory with the pages that belong to no context, or pages
   * that are already loaded. `index` is served at `/`, and `about` at `/about`.
   */
  readonly pages?: URL | LoadedContexts["pages"];
  /**
   * At most one for each port. With a URL for `contexts`, the adapters in
   * `adapters/<name>.adapter.ts` files are found, so list only the others here. One in this
   * list replaces the one that was found for its port.
   */
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  /** Resolves the actor. Defaults to the actor stored in `session`. */
  readonly authenticate?: Authenticate;
  /** Enables CSRF checks for commands, and adds CSRF tokens to the forms of pages. */
  readonly session?: SessionStore;
  /** The commands that start and end a `session`. */
  readonly sessionCommands?: SessionCommandNames;
  /**
   * A public page that browsers get instead of a JSON failure. Its input is
   * `{ status: t.int(), error: t.string() }`.
   */
  readonly errorPage?: string;
  /** Wraps every command and every subscriber run. */
  readonly transaction?: TransactionPort;
  /** Replaces the dispatcher that runs subscribers. */
  readonly eventDispatcher?: EventDispatcherPort;
  /**
   * Stores events in the transaction of the command, and runs subscribers from there
   * with retries. Requires a `transaction`.
   */
  readonly outbox?: OutboxOptions;
  /** Stores the progress of sagas. Required if there are any, together with an `outbox`. */
  readonly sagas?: { readonly store: SagaStore };
  /**
   * Lets clients repeat a command safely, with an `Idempotency-Key` header.
   * Requires a `transaction`.
   */
  readonly idempotency?: IdempotencyStore;
  /** Required for pages that use `view`. */
  readonly renderer?: Renderer<TView>;
  readonly templateRenderer?: TemplateRenderer;
  /**
   * Serves an OpenAPI description of every operation at `/openapi.json`, to those `access`
   * allows. `name` and `version` default to those in the `package.json` of the directory in
   * which the app is started.
   */
  readonly openapi?: OpenApiOptions;
  /**
   * Serves `/health/live`, and `/health/ready`, which runs the checks. Pass `{}` if there
   * is nothing to check.
   */
  readonly health?: HealthOptions;
  /**
   * Lets other sites call operations from a browser. They cannot send the session
   * cookie, so they need another way to authenticate, such as a token.
   */
  readonly cors?: CorsOptions;
  /**
   * Changes the security headers of every response. `null` leaves out a default one.
   * By default, a content security policy limits pages to scripts, styles, and images
   * of the app itself.
   */
  readonly securityHeaders?: SecurityHeaders;
  /** Served at `/public/`. */
  readonly publicDir?: string;
  readonly maxBodyBytes?: number;
  /**
   * Decides whether a client has sent too many requests, which then get a `429`. It runs
   * before the body is read. If it throws, the request fails.
   */
  readonly rateLimit?: RateLimit;
  /**
   * Aborts the `signal` of adapters after this time. It does not stop work that ignores
   * the signal. There is no limit by default.
   */
  readonly requestTimeoutMs?: number;
  /** Receives everything that is thrown. By default, errors are written to stderr. */
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
}

/** What an application consists of, whichever way it runs. */
export interface App<TView = unknown> extends AppOptions<TView> {
  readonly kind: "app";
}

function assertCompatibleOptions(options: AppOptions<never>): void {
  const { transaction, outbox, eventDispatcher, sagas, idempotency, session, sessionCommands, cors } =
    options;
  const { requestTimeoutMs } = options;
  if (outbox && eventDispatcher) {
    throw new Error("An app accepts either outbox or eventDispatcher, not both.");
  }
  if (outbox && !transaction) {
    throw new Error("App option outbox requires a transaction.");
  }
  if (sagas && !outbox) {
    throw new Error("App option sagas requires an outbox.");
  }
  if (idempotency && !transaction) {
    throw new Error("App option idempotency requires a transaction.");
  }
  if (sessionCommands && !session) {
    throw new Error("App option sessionCommands requires a session.");
  }
  if (requestTimeoutMs !== undefined && (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1)) {
    throw new Error("App option requestTimeoutMs must be a positive integer.");
  }
  if (cors) {
    assertCorsOrigins(cors);
  }
  resolveSecurityHeaders(options.securityHeaders);
}

/**
 * Describes an application, without starting it or loading its contexts. Pass
 * the result to `serve()`, or to a package for another runtime, such as `@fuchsiajs/lambda`.
 */
export function app<TView = unknown>(options: AppOptions<TView>): App<TView> {
  assertCompatibleOptions(options as AppOptions<never>);
  assertOneAdapterPerPort(options.adapters ?? []);
  return Object.freeze({ ...options, onError: options.onError ?? logError, kind: "app" as const });
}

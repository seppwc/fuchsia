import type { GuardAccess } from "../application/access/guard";
import type { Authenticate, EntryPointCall } from "../application/entry-point";
import type { EventDispatcherPort } from "../application/events/event-ports";
import type { OutboxStore } from "../application/events/outbox";
import type { RelaySettings } from "../application/events/outbox-relay";
import type { IdempotencyStore } from "../application/operations/idempotency";
import type { Renderer, TemplateRenderer } from "../application/pages/page";
import { AdapterRegistry } from "../application/ports/adapter-registry";
import type { PortAdapter, PortKind } from "../application/ports/ports";
import type { TransactionPort } from "../application/transaction";
import type { SessionCommandNames } from "../http/session/session-commands";
import type { SessionStore } from "../http/session/session-store";
import type { LoadedContexts } from "../node/context-loader";

export interface OutboxOptions {
  readonly store: OutboxStore;
  /** `false` if another process runs an `OutboxRelay`. */
  readonly relay?: RelaySettings | false;
}

export interface AppOptions<TView = unknown> {
  /** The contexts directory, or contexts that are already loaded. */
  readonly contexts: string | URL | Partial<LoadedContexts>;
  /** Exactly one for every port in use. */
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
  /** Wraps every command and every policy run. */
  readonly transaction?: TransactionPort;
  /** Replaces the dispatcher that runs policies. */
  readonly eventDispatcher?: EventDispatcherPort;
  /**
   * Stores events in the transaction of the command, and runs policies from there
   * with retries. Requires a `transaction`.
   */
  readonly outbox?: OutboxOptions;
  /**
   * Lets clients repeat a command safely, with an `Idempotency-Key` header.
   * Requires a `transaction`.
   */
  readonly idempotency?: IdempotencyStore;
  /** Required for pages that use `view`. */
  readonly renderer?: Renderer<TView>;
  readonly templateRenderer?: TemplateRenderer;
  /** Serves a description of every operation at `/schema`, to those `access` allows. */
  readonly schema?: { readonly access: GuardAccess };
  /** Served at `/public/`. */
  readonly publicDir?: string;
  readonly maxBodyBytes?: number;
  /** Without it, the errors behind a `500` are not logged. */
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
}

/** The definitions that one function serves, keyed by `<context>.<name>`. */
export type AppParts =
  | {
      readonly operations: LoadedContexts["operations"];
      /**
       * Every policy, of any context, that reacts to an event of these operations.
       * Required, because an event without its policies is lost without an error.
       */
      readonly policies: LoadedContexts["policies"];
      readonly pages?: LoadedContexts["pages"];
    }
  | {
      readonly pages: LoadedContexts["pages"];
      readonly operations?: undefined;
      readonly policies?: undefined;
    };

/** What an application consists of, whichever way it runs. */
export interface App<TView = unknown> extends AppOptions<TView> {
  readonly kind: "app";
}

export function isApp(value: object): value is App {
  return (value as { kind?: unknown }).kind === "app";
}

function assertCompatibleOptions(options: AppOptions<never>): void {
  const { transaction, outbox, eventDispatcher, idempotency, session, sessionCommands } = options;
  if (outbox && eventDispatcher) {
    throw new Error("An app accepts either outbox or eventDispatcher, not both.");
  }
  if (outbox && !transaction) {
    throw new Error("App option outbox requires a transaction.");
  }
  if (idempotency && !transaction) {
    throw new Error("App option idempotency requires a transaction.");
  }
  if (sessionCommands && !session) {
    throw new Error("App option sessionCommands requires a session.");
  }
}

/**
 * Describes an application, without starting it or loading its contexts. Pass
 * the result to `serve()`, or to a package for another runtime, such as `@fuchsiajs/lambda`.
 */
export function app<TView = unknown>(options: AppOptions<TView>): App<TView> {
  assertCompatibleOptions(options as AppOptions<never>);
  // Rejects a port that has more than one adapter.
  new AdapterRegistry(options.adapters);
  return Object.freeze({ ...options, kind: "app" as const });
}

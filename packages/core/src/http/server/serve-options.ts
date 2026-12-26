import type { GuardAccess } from "../../application/access/guard";
import type { Authenticate, EntryPointCall } from "../../application/entry-point";
import type { EventDispatcherPort } from "../../application/events/event-ports";
import type { OutboxStore } from "../../application/events/outbox";
import type { RelaySettings } from "../../application/events/outbox-relay";
import type { IdempotencyStore } from "../../application/operations/idempotency";
import type { Renderer, TemplateRenderer } from "../../application/pages/page";
import type { PortAdapter, PortKind } from "../../application/ports/ports";
import type { TransactionPort } from "../../application/transaction";
import type { LoadedContexts } from "../../node/context-loader";
import type { SessionCommandNames } from "../session/session-commands";
import type { SessionStore } from "../session/session-store";

export interface OutboxOptions {
  readonly store: OutboxStore;
  /** `false` if another process runs an `OutboxRelay`. */
  readonly relay?: RelaySettings | false;
}

export interface ServeOptions<TView = unknown> {
  /** The contexts directory, or contexts that are already loaded. */
  readonly contexts: string | Partial<LoadedContexts>;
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
  readonly port?: number;
  readonly hostname?: string;
  readonly maxBodyBytes?: number;
  /** Without it, the errors behind a `500` are not logged. */
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
}

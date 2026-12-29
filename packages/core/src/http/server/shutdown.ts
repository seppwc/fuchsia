import type { Server } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { OutboxRelay } from "../../application/events/outbox-relay";
import type { HealthChecks } from "../health/health-checks";

/** Docker and Cloud Run stop a process by force after 10 seconds. */
const DEFAULT_TIMEOUT_MS = 8_000;

export interface CloseOptions {
  /**
   * How long to keep accepting requests while `/health/ready` already fails, so that a
   * load balancer can notice. Defaults to 0.
   */
  readonly drainMs?: number;
  /** How long open requests and a running subscriber may take after that. Defaults to 8 seconds. */
  readonly timeoutMs?: number;
}

function assertDuration(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`close() option ${name} must be a whole number of milliseconds.`);
  }
  return value;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolveClose, rejectClose) => {
    server.close((error) => (error ? rejectClose(error) : resolveClose()));
  });
}

/** Stops the parts of a running app in order: first new requests, then open ones, then the relay. */
export class Shutdown {
  constructor(
    private readonly parts: {
      readonly server: Server;
      readonly health?: HealthChecks;
      readonly relay?: OutboxRelay;
      /** Receives the reason if something had to be cut off. */
      readonly reportError: (error: unknown) => void;
    },
  ) {}

  async run({ drainMs = 0, timeoutMs = DEFAULT_TIMEOUT_MS }: CloseOptions): Promise<void> {
    assertDuration("drainMs", drainMs);
    assertDuration("timeoutMs", timeoutMs);
    const { server, health, relay, reportError } = this.parts;
    health?.startShutdown();
    if (drainMs > 0) {
      await delay(drainMs);
    }

    const timer = new AbortController();
    const timedOut = delay(timeoutMs, "timedOut" as const, { signal: timer.signal });
    timedOut.catch(() => undefined);
    try {
      const closed = closeServer(server);
      if ((await Promise.race([closed, timedOut])) === "timedOut") {
        server.closeAllConnections();
        reportError(new Error(`Requests were cut off, because they took longer than ${timeoutMs} ms to finish.`));
        await closed;
      }
    } finally {
      if ((await Promise.race([relay?.stop(), timedOut])) === "timedOut") {
        reportError(new Error("A subscriber was still running at the end of the shutdown."));
      }
      timer.abort();
    }
  }
}

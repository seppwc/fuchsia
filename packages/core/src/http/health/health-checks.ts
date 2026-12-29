import type { AppOptions } from "../../composition/app";
import type { HttpResponse, RequestHandler } from "../http-message";
import { parseRequestUrl } from "../requests/request-url";
import { jsonResponse, NOT_CACHED } from "../responses/responses";

const LIVE_PATH = "/health/live";
const READY_PATH = "/health/ready";
const SERVICE_UNAVAILABLE = 503;
const CHECK_TIMEOUT_MS = 5_000;

/** Throws or rejects if the app cannot work without what it checks. */
export type HealthCheck = () => unknown;

export interface HealthOptions {
  /** What the app needs to answer requests, by name, such as `database`. */
  readonly checks?: Readonly<Record<string, HealthCheck>>;
}

async function runInTime(check: HealthCheck): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The check took longer than ${CHECK_TIMEOUT_MS} ms.`)),
      CHECK_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([Promise.resolve().then(check), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Tells load balancers and orchestrators whether to send requests, and whether to restart. */
export class HealthChecks {
  private isShuttingDown = false;
  private running?: Promise<boolean>;

  constructor(
    private readonly options: HealthOptions,
    private readonly onError: AppOptions["onError"],
  ) {}

  /** From now on, the app is not ready, so that it gets no new requests. */
  startShutdown(): void {
    this.isShuttingDown = true;
  }

  /** Answers the health paths, and leaves everything else to `handle`. */
  wrap(handle: RequestHandler): RequestHandler {
    return async (request) => {
      const isRead = request.method === "GET" || request.method === "HEAD";
      switch (isRead ? parseRequestUrl(request.target)?.pathname : undefined) {
        case LIVE_PATH:
          return this.respond(true);
        case READY_PATH:
          return this.respond(!this.isShuttingDown && (await this.passesChecks()));
        default:
          return handle(request);
      }
    };
  }

  private respond(isHealthy: boolean): HttpResponse {
    return isHealthy
      ? jsonResponse(200, { ok: true }, NOT_CACHED)
      : jsonResponse(SERVICE_UNAVAILABLE, { ok: false, error: "unavailable" }, NOT_CACHED);
  }

  /** Requests at the same time share one run, so that they cannot overload the database. */
  private passesChecks(): Promise<boolean> {
    this.running ??= this.runChecks().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async runChecks(): Promise<boolean> {
    const results = await Promise.all(
      Object.entries(this.options.checks ?? {}).map(async ([name, check]) => {
        try {
          await runInTime(check);
          return true;
        } catch (error) {
          this.onError?.(error, { name: `health:${name}`, input: undefined });
          return false;
        }
      }),
    );
    return results.every((hasPassed) => hasPassed);
  }
}

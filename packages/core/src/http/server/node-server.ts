import type { Server } from "node:http";
import type { App } from "../../composition/app";
import { connectApp } from "../../composition/connect-app";
import { addPackages } from "../../composition/context-packages/add-packages";
import { createEventDelivery } from "../../composition/event-delivery";
import { resolveDefinitions } from "../../node/context-loader";
import { HealthChecks } from "../health/health-checks";
import { createHttpServer, listen } from "./http-listener";
import { handleRequests } from "./request-handler";
import { Shutdown, type CloseOptions } from "./shutdown";

export interface ListenOptions {
  readonly port?: number;
  readonly hostname?: string;
}

export interface FuchsiaServer {
  readonly port: number;
  readonly url: string;
  readonly server: Server;
  /**
   * Stops accepting requests, and resolves once open ones and the subscriber that is
   * running have finished, or at the end of `timeoutMs`. Only the first call counts.
   */
  close(options?: CloseOptions): Promise<void>;
}

const DEFAULT_PORT = 3000;
const DEFAULT_HOSTNAME = "127.0.0.1";

/** Starts a `node:http` server for the operations, pages, subscribers, and sagas of an app. */
export async function serve<TView = unknown>(
  definedApp: App<TView>,
  { port: requestedPort = DEFAULT_PORT, hostname = DEFAULT_HOSTNAME }: ListenOptions = {},
): Promise<FuchsiaServer> {
  const contexts = await addPackages(await resolveDefinitions(definedApp), definedApp.packages);
  const app = await connectApp(definedApp, contexts);
  const eventDelivery = createEventDelivery(contexts, app);
  const { health: healthOptions, onError } = app;
  const health = healthOptions && new HealthChecks(healthOptions, onError);
  const handle = handleRequests(app, contexts, eventDelivery);
  const server = createHttpServer(health ? health.wrap(handle) : handle, onError);
  const port = await listen(server, requestedPort, hostname);
  eventDelivery.relay?.start();

  const shutdown = new Shutdown({
    server,
    health,
    relay: eventDelivery.relay,
    reportError: (error) => onError?.(error, { name: "shutdown", input: undefined }),
  });
  let closing: Promise<void> | undefined;

  return {
    port,
    url: `http://${hostname}:${port}`,
    server,
    close: (options = {}) => (closing ??= shutdown.run(options)),
  };
}

import type { Server } from "node:http";
import { app as defineApp, isApp, type App, type AppOptions } from "../../composition/app";
import { createEventDelivery } from "../../composition/event-delivery";
import { resolveContexts } from "../../node/context-loader";
import { createHttpServer, listen } from "./http-listener";
import { assertSessionCommands, handleRequests } from "./request-handler";

export interface ListenOptions {
  readonly port?: number;
  readonly hostname?: string;
}

export interface ServeOptions<TView = unknown> extends AppOptions<TView>, ListenOptions {}

export interface FuchsiaServer {
  readonly port: number;
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

const DEFAULT_PORT = 3000;
const DEFAULT_HOSTNAME = "127.0.0.1";

/** Starts a `node:http` server for the operations, pages, and policies of an app. */
export async function serve<TView = unknown>(
  app: App<TView>,
  options?: ListenOptions,
): Promise<FuchsiaServer>;
/** Describes an app and starts it, for apps that only run as a server. */
export async function serve<TView = unknown>(
  options: ServeOptions<TView>,
): Promise<FuchsiaServer>;
export async function serve<TView>(
  appOrOptions: App<TView> | ServeOptions<TView>,
  listenOptions: ListenOptions = {},
): Promise<FuchsiaServer> {
  return isApp(appOrOptions)
    ? startServer(appOrOptions, listenOptions)
    : startServer(defineApp(appOrOptions), appOrOptions);
}

async function startServer<TView>(
  app: App<TView>,
  { port: requestedPort = DEFAULT_PORT, hostname = DEFAULT_HOSTNAME }: ListenOptions,
): Promise<FuchsiaServer> {
  const contexts = await resolveContexts(app.contexts);
  assertSessionCommands(app, contexts);
  const eventDelivery = createEventDelivery(contexts.policies, app);
  const server = createHttpServer(handleRequests(app, contexts, eventDelivery), app.onError);
  const port = await listen(server, requestedPort, hostname);
  eventDelivery.relay?.start();

  return {
    port,
    url: `http://${hostname}:${port}`,
    server,
    async close() {
      try {
        await new Promise<void>((resolveClose, rejectClose) => {
          server.close((error) => (error ? rejectClose(error) : resolveClose()));
        });
      } finally {
        await eventDelivery.relay?.stop();
      }
    },
  };
}

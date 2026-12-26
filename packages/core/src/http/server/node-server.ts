import type { Server } from "node:http";
import { loadContexts, type LoadedContexts } from "../../node/context-loader";
import { resolveTemplatePath } from "../../node/template-file";
import { createEventDelivery } from "./event-delivery";
import { createHttpServer, listen } from "./http-listener";
import { createRequestHandlers } from "./request-handlers";
import type { ServeOptions } from "./serve-options";

export interface FuchsiaServer {
  readonly port: number;
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
}

const DEFAULT_PORT = 3000;
const DEFAULT_HOSTNAME = "127.0.0.1";
const NO_CONTEXTS: LoadedContexts = { operations: {}, pages: {}, policies: {} };

/** Starts a `node:http` server for the operations, pages, and policies in `contexts`. */
export async function serve<TView = unknown>(
  options: ServeOptions<TView>,
): Promise<FuchsiaServer> {
  const contexts =
    typeof options.contexts === "string"
      ? await loadContexts(options.contexts)
      : { ...NO_CONTEXTS, ...options.contexts };
  for (const { template } of Object.values(contexts.pages)) {
    if (template !== undefined) {
      resolveTemplatePath(template);
    }
  }

  const eventDelivery = createEventDelivery(contexts.policies, options);
  const server = createHttpServer(
    createRequestHandlers(contexts, options, eventDelivery),
    options.onError,
  );
  const hostname = options.hostname ?? DEFAULT_HOSTNAME;
  const port = await listen(server, options.port ?? DEFAULT_PORT, hostname);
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

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@fuchsiajs/core";

const DEFAULT_PORT = 3000;
const currentDir = dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT !== undefined ? Number(process.env.PORT) : DEFAULT_PORT;

const server = await serve({
  contexts: resolve(currentDir, "contexts"),
  port,
});

process.stdout.write(`Listening on ${server.url}\n`);

function shutdown(): void {
  void server.close().then(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

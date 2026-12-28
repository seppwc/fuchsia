import { serve } from "fuchsiajs";
import { minimalApp } from "./app.ts";

const DEFAULT_PORT = 3000;
const port = process.env.PORT !== undefined ? Number(process.env.PORT) : DEFAULT_PORT;

const server = await serve(minimalApp, { port });

process.stdout.write(`Listening on ${server.url}\n`);

function shutdown(): void {
  void server.close().then(() => {
    process.exit(0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

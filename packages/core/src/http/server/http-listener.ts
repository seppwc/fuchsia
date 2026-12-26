import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { builtinFailure } from "../../application/outcome";
import { PayloadTooLargeError } from "../requests/request-body";
import { sendJson } from "../responses/responses";
import type { RequestHandlers } from "./request-handlers";
import type { ServeOptions } from "./serve-options";

const PAYLOAD_TOO_LARGE = 413;

/** Accepts the origin form (`/path`) and the absolute form that proxies send. */
function parseRequestUrl(target: string): URL | null {
  const absoluteUrl = target.startsWith("/") ? `http://localhost${target}` : target;
  return URL.canParse(absoluteUrl) ? new URL(absoluteUrl) : null;
}

/** Node leaves out the body of a response to `HEAD`. */
function toRouteMethod(method = "GET"): string {
  return method === "HEAD" ? "GET" : method;
}

export function createHttpServer<TView>(
  { routes, failureResponder }: RequestHandlers<TView>,
  onError: ServeOptions["onError"],
): Server {
  return createServer(async (req, res) => {
    let name = "";
    try {
      const url = parseRequestUrl(req.url ?? "/");
      if (!url) {
        sendJson(res, 400, builtinFailure("invalidInput"));
        return;
      }
      for (const route of routes) {
        const match = route.match(toRouteMethod(req.method), url);
        if (match) {
          name = match.name;
          await match.respond(req, res);
          return;
        }
      }
      await failureResponder.send(req, res, 404, builtinFailure("notFound"));
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, PAYLOAD_TOO_LARGE, { ok: false, error: "payloadTooLarge" });
        return;
      }
      onError?.(error, { name, input: undefined, headers: req.headers });
      sendJson(res, 500, builtinFailure("internal"));
    }
  });
}

export function listen(server: Server, port: number, hostname: string): Promise<number> {
  return new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, hostname, () => {
      server.off("error", rejectListen);
      resolveListen((server.address() as AddressInfo).port);
    });
  });
}

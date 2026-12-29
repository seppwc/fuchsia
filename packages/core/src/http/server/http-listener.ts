import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { HttpResponse, RequestHandler } from "../http-message";
import { internalErrorResponse, type OnError } from "./request-handler";

/**
 * After `server.close()`, Node still answers clients that use their connection again, so
 * a busy one could hold up the shutdown forever.
 */
function connectionHeaders(server: Server): HttpResponse["headers"] {
  return server.listening ? {} : { connection: "close" };
}

function writeResponse(res: ServerResponse, { status, headers, body }: HttpResponse): void {
  res.writeHead(status, headers);
  // Node leaves out the body of a response to `HEAD`.
  res.end(body);
}

/** Aborts when the connection closes before the response is sent. */
function signalOfClient(res: ServerResponse): AbortSignal {
  const controller = new AbortController();
  res.once("close", () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  });
  return controller.signal;
}

export function createHttpServer(handle: RequestHandler, onError: OnError): Server {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const response = await handle({
      method: req.method ?? "GET",
      target: req.url ?? "/",
      headers: req.headers,
      body: req,
      clientAddress: req.socket.remoteAddress,
      signal: signalOfClient(res),
    });
    try {
      const headers = { ...response.headers, ...connectionHeaders(server) };
      writeResponse(res, { ...response, headers });
    } catch (error) {
      onError?.(error, { name: "", input: undefined, headers: req.headers });
      writeResponse(res, internalErrorResponse());
    }
  });
  return server;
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

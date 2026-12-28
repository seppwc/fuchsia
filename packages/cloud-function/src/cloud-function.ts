import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequestHandler, type App, type AppParts } from "fuchsiajs";

/** Google's functions framework reads the body first, and leaves it in `rawBody`. */
export interface CloudFunctionRequest extends IncomingMessage {
  readonly rawBody?: Uint8Array;
}

export type CloudFunctionHandler = (
  req: CloudFunctionRequest,
  res: ServerResponse,
) => Promise<void>;

/**
 * Creates an HTTP function for Google Cloud. It serves the whole app, or only
 * `parts` of it.
 */
export function cloudFunction<TView = unknown>(
  app: App<TView>,
  parts?: AppParts,
): CloudFunctionHandler {
  const requestHandler = createRequestHandler(app, parts);
  return async (req, res) => {
    const handle = await requestHandler;
    const { status, headers, body } = await handle({
      method: req.method ?? "GET",
      target: req.url ?? "/",
      headers: req.headers,
      // Without a body there is no `rawBody`, and nothing has read the request.
      body: req.rawBody ?? req,
    });
    res.writeHead(status, headers);
    res.end(body);
  };
}

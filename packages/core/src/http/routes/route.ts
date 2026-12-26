import type { IncomingMessage, ServerResponse } from "node:http";

export interface RouteMatch {
  /** Identifies the request to `onError`. */
  readonly name: string;
  respond(req: IncomingMessage, res: ServerResponse): Promise<void> | void;
}

export interface Route {
  match(method: string, url: URL): RouteMatch | null;
}

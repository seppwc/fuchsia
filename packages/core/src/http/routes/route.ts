import type { HttpResponse } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";

export interface RouteMatch {
  /** Identifies the request to `onError`. */
  readonly name: string;
  respond(request: ReceivedRequest): Promise<HttpResponse> | HttpResponse;
}

export interface Route {
  match(method: string, url: URL): RouteMatch | null;
}

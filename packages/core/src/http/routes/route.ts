import type { HttpRequest, HttpResponse } from "../http-message";

export interface RouteMatch {
  /** Identifies the request to `onError`. */
  readonly name: string;
  respond(request: HttpRequest): Promise<HttpResponse> | HttpResponse;
}

export interface Route {
  match(method: string, url: URL): RouteMatch | null;
}

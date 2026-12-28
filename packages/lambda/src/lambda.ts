import { createRequestHandler, type App, type AppParts } from "fuchsiajs";
import {
  toHttpRequest,
  toLambdaResult,
  type LambdaHttpEvent,
  type LambdaHttpResult,
} from "./http-event";

export type LambdaHandler = (event: LambdaHttpEvent) => Promise<LambdaHttpResult>;

/**
 * Creates the handler of a Lambda function for a function URL or an API Gateway
 * HTTP API. It serves the whole app, or only `parts` of it.
 */
export function lambda<TView = unknown>(app: App<TView>, parts?: AppParts): LambdaHandler {
  // Not caught here: Lambda reports a rejection during initialization as a failed start.
  const requestHandler = createRequestHandler(app, parts);
  return async (event) => {
    const request = toHttpRequest(event);
    const handle = await requestHandler;
    return toLambdaResult(await handle(request), request.method);
  };
}

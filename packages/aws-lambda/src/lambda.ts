import { createRequestHandler, type App, type LoadedContexts } from "fuchsiajs";
import {
  toHttpRequest,
  toLambdaResult,
  type LambdaHttpEvent,
  type LambdaHttpResult,
} from "./http-event";

export type LambdaHandler = (event: LambdaHttpEvent) => Promise<LambdaHttpResult>;

/** The definitions that one function serves, keyed by `<context>.<name>`. */
export type LambdaParts =
  | {
      readonly operations: LoadedContexts["operations"];
      /**
       * Every policy, of any context, that reacts to an event of these operations.
       * Required, because an event without its policies is lost without an error.
       */
      readonly policies: LoadedContexts["policies"];
      readonly pages?: LoadedContexts["pages"];
    }
  | {
      readonly pages: LoadedContexts["pages"];
      readonly operations?: undefined;
      readonly policies?: undefined;
    };

/**
 * Creates the handler of a Lambda function for a function URL or an API Gateway
 * HTTP API. It serves the whole app, or only `parts` of it.
 */
export function lambda<TView = unknown>(app: App<TView>, parts?: LambdaParts): LambdaHandler {
  // Not caught here: Lambda reports a rejection during initialization as a failed start.
  const requestHandler = createRequestHandler(app, parts && definedParts(parts));
  return async (event) => {
    const request = toHttpRequest(event);
    const handle = await requestHandler;
    return toLambdaResult(await handle(request), request.method);
  };
}

function definedParts({ operations = {}, pages = {}, policies = {} }: LambdaParts): LoadedContexts {
  return { operations, pages, policies };
}

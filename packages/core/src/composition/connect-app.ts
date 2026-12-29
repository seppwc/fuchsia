import { connectModules } from "../application/modules/connect-modules";
import type { LoadedContexts } from "../node/context-loader";
import type { App } from "./app";

/** Lets the adapters of an app call the modules of its contexts. */
export function connectApp<TView>(app: App<TView>, contexts: LoadedContexts): App<TView> {
  const { adapters = [], onActivity, tracing, onError } = app;
  return {
    ...app,
    adapters: connectModules(adapters, contexts, {
      onActivity,
      tracing,
      reportError: (error) => onError?.(error, { name: "modules", input: undefined }),
    }),
  };
}

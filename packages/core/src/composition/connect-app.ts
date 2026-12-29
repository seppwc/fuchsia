import { fileURLToPath } from "node:url";
import { connectModules } from "../application/modules/connect-modules";
import { addFoundAdapters, loadAdapters } from "../node/adapter-loader";
import type { LoadedContexts } from "../node/context-loader";
import type { App } from "./app";

/** Finds the adapters of an app, and lets them call the modules of its contexts. */
export async function connectApp<TView>(
  app: App<TView>,
  contexts: LoadedContexts,
): Promise<App<TView>> {
  const { adapters = [], onActivity, tracing, onError } = app;
  const allAdapters =
    app.contexts instanceof URL
      ? await loadAdapters(fileURLToPath(app.contexts), adapters)
      : addFoundAdapters(adapters, app.contexts.adapterFiles ?? []);
  return {
    ...app,
    adapters: connectModules(allAdapters, contexts, {
      onActivity,
      tracing,
      reportError: (error) => onError?.(error, { name: "modules", input: undefined }),
    }),
  };
}

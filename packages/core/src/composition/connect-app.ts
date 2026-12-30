import { fileURLToPath } from "node:url";
import { connectContracts } from "../application/contracts/connect-contracts";
import { addFoundAdapters, loadAdapters } from "../node/adapter-loader";
import type { LoadedContexts } from "../node/context-loader";
import type { App } from "./app";

/** Finds the adapters of an app, and lets them call the contracts of its contexts. */
export async function connectApp<TView>(
  app: App<TView>,
  contexts: LoadedContexts,
): Promise<App<TView>> {
  const { packages = [], onActivity, tracing, onError } = app;
  const adapters = [...(app.adapters ?? []), ...packages.flatMap((added) => added.adapters)];
  const allAdapters =
    app.contexts instanceof URL
      ? await loadAdapters(fileURLToPath(app.contexts), adapters)
      : addFoundAdapters(adapters, app.contexts.adapterFiles ?? []);
  return {
    ...app,
    adapters: connectContracts(allAdapters, contexts, {
      onActivity,
      tracing,
      reportError: (error) => onError?.(error, { name: "contracts", input: undefined }),
    }),
  };
}

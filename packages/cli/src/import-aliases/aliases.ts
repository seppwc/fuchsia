import * as nodeModule from "node:module";
import { resolve } from "./alias-hooks";

/** Missing in Node.js before 22.15, and in the types of version 20. */
interface SynchronousHooks {
  readonly registerHooks?: (hooks: { readonly resolve: typeof resolve }) => void;
}

const { registerHooks } = nodeModule as SynchronousHooks;

// Importing this module is enough, so that it can be used as `node --import @fuchsiajs/cli/aliases`.
if (registerHooks) {
  registerHooks({ resolve });
} else {
  nodeModule.register("./alias-hooks.mjs", import.meta.url);
}

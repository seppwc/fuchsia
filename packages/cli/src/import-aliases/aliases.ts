import { registerHooks } from "node:module";
import { resolve } from "./alias-hooks";

// Importing this module is enough, so that it can be used as `node --import @fuchsiajs/cli/aliases`.
registerHooks({ resolve });

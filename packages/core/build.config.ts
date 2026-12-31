import { defineBuildConfig } from "unbuild";

/** The types of rules come from TypeScript, which an app does not need to have. */
const RULES_DIR = "/src/rules/";

/**
 * Puts all types in one file, with only the public ones exported from it. Otherwise, a type that two
 * entry points share is exported from a file that an app cannot import, and TypeScript cannot write
 * the declarations of an app that uses it (TS2742).
 */
const typesInOneFile = {
  name: "types-in-one-file",
  outputOptions: (options: object) => ({
    ...options,
    manualChunks: (id: string) => (id.includes(RULES_DIR) ? undefined : "types"),
  }),
};

export default defineBuildConfig({
  entries: [
    "src/index",
    { input: "src/internal/index", name: "internal" },
    { input: "src/rules/index", name: "rules" },
    { input: "src/runtime/index", name: "runtime" },
  ],
  clean: true,
  declaration: true,
  rollup: {
    emitCJS: true,
  },
  hooks: {
    "rollup:dts:options"(_context, options) {
      options.plugins = [options.plugins, typesInOneFile];
    },
  },
});

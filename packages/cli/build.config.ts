import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: [
    "src/index",
    "src/bin",
    { input: "src/import-aliases/aliases", name: "aliases" },
  ],
  clean: true,
  declaration: true,
  rollup: {
    emitCJS: true,
  },
});

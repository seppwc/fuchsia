import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: [
    "src/index",
    { input: "src/internal/index", name: "internal" },
    { input: "src/rules/index", name: "rules" },
  ],
  clean: true,
  declaration: true,
  rollup: {
    emitCJS: true,
  },
});

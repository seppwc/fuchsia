import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: ["src/index"],
  clean: true,
  // TypeScript loads the plugin by its name, and no code imports it.
  declaration: false,
  // The language server of TypeScript loads plugins with require().
  rollup: {
    emitCJS: true,
  },
});

import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: ["src/index", { input: "src/browser/explorer", name: "browser/explorer" }],
  clean: true,
  declaration: true,
  // Browsers and Node.js 22 support it, and explorer.ts awaits at the top level.
  rollup: { esbuild: { target: "es2022" } },
});

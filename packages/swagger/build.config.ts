import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineBuildConfig } from "unbuild";

const ASSETS_DIR = "dist/assets";

const SWAGGER_UI_DIR = dirname(
  createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"),
);

/** What the page needs, and the licenses that have to go with it. */
const SWAGGER_UI_FILES = [
  "swagger-ui-bundle.js",
  "swagger-ui-bundle.js.LICENSE.txt",
  "swagger-ui.css",
  "LICENSE",
  "NOTICE",
];

/**
 * Copies Swagger UI into the package. As a dependency, it would install every variant of
 * itself, and `@scarf/scarf`, which reports installs to an analytics service.
 */
async function copyAssets(): Promise<void> {
  await mkdir(ASSETS_DIR, { recursive: true });
  await Promise.all([
    ...SWAGGER_UI_FILES.map((file) => cp(join(SWAGGER_UI_DIR, file), join(ASSETS_DIR, file))),
    cp("src/browser/start.js", join(ASSETS_DIR, "start.js")),
  ]);
}

export default defineBuildConfig({
  entries: ["src/index"],
  clean: true,
  declaration: true,
  hooks: { "build:done": copyAssets },
});

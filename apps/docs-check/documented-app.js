import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DOCS_DIR = fileURLToPath(new URL("../docs/pages/docs", import.meta.url));
/** Inside this package, so that the apps can import its dependencies. */
const APPS_DIR = fileURLToPath(new URL("./.apps", import.meta.url));
const CODE_BLOCK = /```\w+ filename="([^"]+)"[^\n]*\n([\s\S]*?)```/g;
const TSCONFIG_PAGE = "getting-started";
const TSCONFIG = "tsconfig.json";

/** The files that the code blocks of a page show, in order. */
export function readFiles(page) {
  const source = readFileSync(join(DOCS_DIR, `${page}.mdx`), "utf8");
  return [...source.matchAll(CODE_BLOCK)].map(([, path, content]) => ({ path, content }));
}

/**
 * Writes the files that a reader has after following `pages` in order, and
 * returns the directory. A later version of a file replaces an earlier one.
 */
export function createDocumentedApp(name, pages) {
  const appDir = join(APPS_DIR, name);
  rmSync(appDir, { recursive: true, force: true });

  const tsconfig = readFiles(TSCONFIG_PAGE).filter(({ path }) => path === TSCONFIG);
  for (const { path, content } of [...tsconfig, ...pages.flatMap(readFiles)]) {
    const target = join(appDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  writeFileSync(join(appDir, "package.json"), JSON.stringify({ name, type: "module" }));
  return appDir;
}

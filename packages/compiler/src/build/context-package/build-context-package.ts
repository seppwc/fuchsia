import { readFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { loadCompilerConfig } from "../../program";
import { findDirUrl, MANIFEST_OUTPUT, renderManifest } from "../app-manifest";
import { assertSafeOutDir, copyTo, DEFAULT_OUT_DIR, writeTo } from "../output-directory";
import { rewriteAliases } from "../rewrite-aliases";
import { JAVASCRIPT_FILE, TYPESCRIPT_FILE } from "../source-files";
import { compilePackage } from "./compile-package";
import { findPackageFiles, PACKAGE_SOURCE } from "./find-package-files";

const CONTEXT_NAME = /^[a-z][a-z0-9-]*$/;

export interface BuildContextPackageOptions {
  readonly projectRoot: string;
  /** The folder of the context in `src/contexts/`, such as `order-desk`. */
  readonly context: string;
  /** Output directory, relative to `projectRoot`. Defaults to `dist`. */
  readonly outDir?: string;
}

export interface BuildContextPackageResult {
  readonly outDir: string;
  /** The compiled `package.ts`, for the `exports` in `package.json`. */
  readonly entry: string;
  readonly emittedFiles: readonly string[];
}

/** Makes the package use the manifest, so that it also works in a bundle, which has no directories. */
function useManifest(code: string): string {
  const sourceFile = ts.createSourceFile("package.js", code, ts.ScriptTarget.Latest, true);
  const url = findDirUrl(sourceFile, "context", ".");
  if (!url) {
    throw new Error(
      `${PACKAGE_SOURCE} must pass \`context: new URL(".", import.meta.url)\` to contextPackage().`,
    );
  }
  return `import { manifest as fuchsiaManifest } from "../../${MANIFEST_OUTPUT}";\n${code.slice(0, url.getStart())}fuchsiaManifest${code.slice(url.getEnd())}`;
}

/**
 * Compiles one context with its `package.ts` to JavaScript and type declarations, together with
 * what it imports from the rest of `src/`. Throws if it has type errors, or needs another context.
 */
export function buildContextPackage(options: BuildContextPackageOptions): BuildContextPackageResult {
  const { context } = options;
  if (!CONTEXT_NAME.test(context)) {
    throw new Error(`"${context}" is not the kebab-case name of a folder in src/contexts/.`);
  }
  const projectRoot = resolve(options.projectRoot);
  const sourceDir = join(projectRoot, "src");
  const outDir = resolve(projectRoot, options.outDir ?? DEFAULT_OUT_DIR);
  const entryOutput = `contexts/${context}/package.js`;
  assertSafeOutDir(outDir, [sourceDir], entryOutput);

  const { options: compilerOptions } = loadCompilerConfig(projectRoot);
  const files = findPackageFiles({ projectRoot, sourceDir, context, compilerOptions });
  const compiled = compilePackage(
    files.filter((file) => TYPESCRIPT_FILE.test(file)),
    { sourceDir, outDir, compilerOptions },
  );

  const entry = join(outDir, entryOutput);
  const manifest = join(outDir, MANIFEST_OUTPUT);
  if (compiled.some(({ target }) => resolve(target) === manifest)) {
    throw new Error(`Rename src/manifest.ts, because the build generates ${MANIFEST_OUTPUT}.`);
  }
  const outputs = [
    ...compiled.map(({ target, code }) => ({
      target,
      code: resolve(target) === entry ? useManifest(code) : code,
    })),
    { target: manifest, code: renderManifest(sourceDir, files) },
  ];

  rmSync(outDir, { recursive: true, force: true });
  const compiledFiles = outputs.map(({ target, code }) => writeTo(target, code));
  const otherFiles = files
    .filter((file) => !TYPESCRIPT_FILE.test(file))
    .map((file) => {
      const target = join(outDir, relative(sourceDir, file));
      return JAVASCRIPT_FILE.test(file)
        ? writeTo(target, rewriteAliases(readFileSync(file, "utf8"), file, sourceDir))
        : copyTo(file, target);
    });
  return {
    outDir,
    entry,
    emittedFiles: [...compiledFiles, ...otherFiles],
  };
}

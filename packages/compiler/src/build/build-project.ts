import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { findAppEntry } from "./app-entry";
import { MANIFEST_OUTPUT, needsManifest, renderManifest, useManifest } from "./app-manifest";
import { assertSafeOutDir, copyTo, DEFAULT_OUT_DIR, writeTo } from "./output-directory";
import { rewriteAliases } from "./rewrite-aliases";
import { JAVASCRIPT_FILE, listFiles, listSourceFiles, TYPESCRIPT_FILE } from "./source-files";
import { loadCompilerConfig } from "../program";

const ENTRY_OUTPUT = "server.js";
const APP_SOURCE = "app.ts";

export interface BuildProjectOptions {
  readonly projectRoot: string;
  /** Output directory, relative to `projectRoot`. Defaults to `dist`. */
  readonly outDir?: string;
}

export interface BuildProjectResult {
  readonly outDir: string;
  /** Compiled modules and other files copied from the source directory. */
  readonly emittedFiles: readonly string[];
  /** Files copied from `<projectRoot>/public`. */
  readonly copiedAssets: readonly string[];
  /** `.html` files copied from the source directory. */
  readonly copiedTemplates: readonly string[];
}

function transpile(filePath: string, source: string, options: ts.CompilerOptions): string {
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName: filePath,
    compilerOptions: options,
    reportDiagnostics: true,
  });
  const syntaxError = diagnostics.find(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (syntaxError) {
    throw new Error(
      `Could not compile "${filePath}": ${ts.flattenDiagnosticMessageText(syntaxError.messageText, "\n")}`,
    );
  }
  return outputText;
}

/** Returns `src/app.ts`, which has to use the manifest. */
function findAppFile(sourceDir: string, sourceFiles: readonly string[]): string {
  const appFile = join(sourceDir, APP_SOURCE);
  if (!sourceFiles.includes(appFile)) {
    throw new Error(`Could not find src/${APP_SOURCE}, which describes the app.`);
  }
  return appFile;
}

/**
 * Compiles `src/` to JavaScript and copies its other files, such as page templates, to the same
 * relative paths. The aliases `@/` and `~/` become relative paths. `public/` is copied to `<outDir>/public`. The app finds its operations, pages,
 * and subscribers in a generated `manifest.js`, instead of reading `contexts/` and
 * `pages/` when it starts.
 * Types are not checked; use `checkProject()` for that.
 */
export function buildProject(options: BuildProjectOptions): BuildProjectResult {
  const projectRoot = resolve(options.projectRoot);
  const outDir = resolve(projectRoot, options.outDir ?? DEFAULT_OUT_DIR);
  const publicDir = join(projectRoot, "public");
  const sourceDir = dirname(findAppEntry(projectRoot));
  assertSafeOutDir(outDir, [sourceDir, publicDir], ENTRY_OUTPUT);

  const compilerOptions: ts.CompilerOptions = {
    ...loadCompilerConfig(projectRoot).options,
    module: ts.ModuleKind.ESNext,
    rewriteRelativeImportExtensions: true,
    noEmit: false,
    declaration: false,
    sourceMap: false,
    inlineSourceMap: false,
  };

  const sourceFiles = listSourceFiles(sourceDir);
  const appFile = needsManifest(sourceDir) ? findAppFile(sourceDir, sourceFiles) : undefined;
  const compiledModules = sourceFiles
    .filter((file) => TYPESCRIPT_FILE.test(file))
    .map((file) => {
      const source = rewriteAliases(readFileSync(file, "utf8"), file, sourceDir);
      return {
        target: join(outDir, relative(sourceDir, file).replace(TYPESCRIPT_FILE, ".$1js")),
        code: transpile(
          file,
          file === appFile ? useManifest(source, file, sourceDir) : source,
          compilerOptions,
        ),
      };
    });
  if (appFile !== undefined) {
    const target = join(outDir, MANIFEST_OUTPUT);
    if (compiledModules.some((module) => module.target === target)) {
      throw new Error(`Rename src/manifest.ts, because the build generates ${MANIFEST_OUTPUT}.`);
    }
    compiledModules.push({ target, code: renderManifest(sourceDir, sourceFiles) });
  }
  const otherFiles = sourceFiles.filter((file) => !TYPESCRIPT_FILE.test(file));

  rmSync(outDir, { recursive: true, force: true });

  const emittedFiles = compiledModules.map(({ target, code }) => writeTo(target, code));
  const copiedTemplates: string[] = [];
  for (const file of otherFiles) {
    const target = copyTo(file, join(outDir, relative(sourceDir, file)));
    if (JAVASCRIPT_FILE.test(file)) {
      writeFileSync(target, rewriteAliases(readFileSync(file, "utf8"), file, sourceDir), "utf8");
    }
    (file.endsWith(".html") ? copiedTemplates : emittedFiles).push(target);
  }
  const publicFiles = existsSync(publicDir) ? listFiles(publicDir) : [];
  const copiedAssets = publicFiles.map((file) =>
    copyTo(file, join(outDir, "public", relative(publicDir, file))),
  );

  return { outDir, emittedFiles, copiedAssets, copiedTemplates };
}

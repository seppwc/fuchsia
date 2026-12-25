import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { IGNORED_DIRS, loadCompilerConfig } from "./program";

const DEFAULT_OUT_DIR = "dist";
const ENTRY_SOURCE = "app.ts";
const ENTRY_OUTPUT = "app.js";
const TYPESCRIPT_FILE = /\.([cm]?)tsx?$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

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

function isWithin(parentDir: string, candidate: string): boolean {
  const rel = relative(parentDir, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function findSourceDir(projectRoot: string): string {
  for (const candidate of [join(projectRoot, "src"), projectRoot]) {
    if (existsSync(join(candidate, ENTRY_SOURCE))) {
      return candidate;
    }
  }
  throw new Error(`Could not find src/${ENTRY_SOURCE} or ${ENTRY_SOURCE} in "${projectRoot}".`);
}

function assertSafeOutDir(
  outDir: string,
  projectRoot: string,
  sourceDir: string,
  publicDir: string,
): void {
  const overlapsSource = sourceDir !== projectRoot && isWithin(sourceDir, outDir);
  if (isWithin(outDir, sourceDir) || overlapsSource || isWithin(publicDir, outDir) || isWithin(outDir, publicDir)) {
    throw new Error(`Output directory "${outDir}" must not overlap the project's source files.`);
  }
  if (!existsSync(outDir)) {
    return;
  }
  if (!statSync(outDir).isDirectory()) {
    throw new Error(`Output path "${outDir}" is not a directory.`);
  }
  if (readdirSync(outDir).length > 0 && !existsSync(join(outDir, ENTRY_OUTPUT))) {
    throw new Error(
      `Output directory "${outDir}" is not empty and has no ${ENTRY_OUTPUT} from a previous build. Empty it or choose another directory.`,
    );
  }
}

function listFiles(dir: string, skippedDirs: ReadonlySet<string>): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) || skippedDirs.has(fullPath)
        ? []
        : listFiles(fullPath, skippedDirs);
    }
    return entry.isFile() ? [fullPath] : [];
  });
}

function transpile(filePath: string, options: ts.CompilerOptions): string {
  const { outputText, diagnostics = [] } = ts.transpileModule(readFileSync(filePath, "utf8"), {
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

function copyTo(source: string, target: string): string {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  return target;
}

/**
 * Compiles the directory containing `app.ts` to JavaScript and copies its other
 * files, such as page templates, to the same relative paths. `public/` is copied
 * to `<outDir>/public`. Types are not checked; use `checkProject()` for that.
 */
export function buildProject(options: BuildProjectOptions): BuildProjectResult {
  const projectRoot = resolve(options.projectRoot);
  const outDir = resolve(projectRoot, options.outDir ?? DEFAULT_OUT_DIR);
  const publicDir = join(projectRoot, "public");
  const sourceDir = findSourceDir(projectRoot);
  assertSafeOutDir(outDir, projectRoot, sourceDir, publicDir);

  const compilerOptions: ts.CompilerOptions = {
    ...loadCompilerConfig(projectRoot).options,
    module: ts.ModuleKind.ESNext,
    rewriteRelativeImportExtensions: true,
    noEmit: false,
    declaration: false,
    sourceMap: false,
    inlineSourceMap: false,
  };

  const sourceFiles = listFiles(sourceDir, new Set([outDir, publicDir])).filter(
    (file) => !DECLARATION_FILE.test(file) && !TEST_FILE.test(basename(file)),
  );
  const compiledModules = sourceFiles
    .filter((file) => TYPESCRIPT_FILE.test(file))
    .map((file) => ({
      target: join(outDir, relative(sourceDir, file).replace(TYPESCRIPT_FILE, ".$1js")),
      code: transpile(file, compilerOptions),
    }));
  const otherFiles = sourceFiles.filter((file) => !TYPESCRIPT_FILE.test(file));

  rmSync(outDir, { recursive: true, force: true });

  const emittedFiles = compiledModules.map(({ target, code }) => {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, code, "utf8");
    return target;
  });
  const copiedTemplates: string[] = [];
  for (const file of otherFiles) {
    const target = copyTo(file, join(outDir, relative(sourceDir, file)));
    (file.endsWith(".html") ? copiedTemplates : emittedFiles).push(target);
  }
  const publicFiles = existsSync(publicDir) ? listFiles(publicDir, new Set()) : [];
  const copiedAssets = publicFiles.map((file) =>
    copyTo(file, join(outDir, "public", relative(publicDir, file))),
  );

  return { outDir, emittedFiles, copiedAssets, copiedTemplates };
}

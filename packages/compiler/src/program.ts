import { readdirSync } from "node:fs";
import { join, normalize, relative, resolve, sep } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import type { RuleContext } from "fuchsiajs/rules";
import ts from "typescript";

export type Version = `${number}.${number}.${number}`;

export interface Diagnostic {
  readonly file: string;
  readonly line?: number;
  readonly column?: number;
  /** Where the code with the problem ends. Not set if the problem is about a whole file. */
  readonly endLine?: number;
  /** The column after the last character. */
  readonly endColumn?: number;
  readonly rule: string;
  readonly message: string;
  readonly fix: string;
  /** The reason for a rule of your team. Built-in rules have none. */
  readonly why?: string;
  /**
   * The version of FuchsiaJS from which this fails `fuchsia check`, such as `"2.0.0"`. Until
   * then, it only warns. `checkProject()` leaves it out once that version is reached.
   */
  readonly failsFrom?: Version;
}

export type { RuleContext };

export type CheckRule = (ctx: RuleContext) => readonly Diagnostic[];

export const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
export const IGNORED_DIRS = new Set(["node_modules", "dist", "build", ".git"]);

function collectTypeScriptFiles(dir: string, acc: string[]): void {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTypeScriptFiles(fullPath, acc);
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".d.ts")
    ) {
      acc.push(fullPath);
    }
  }
}

/** TypeScript 5 includes all installed `@types` itself, and does not know the wildcard. */
const ALL_INSTALLED_TYPES = Number.parseInt(ts.version, 10) >= 6 ? { types: ["*"] } : {};

/** For a project without a `tsconfig.json`. */
export function createDefaultOptions(projectRoot: string): ts.CompilerOptions {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    ...ALL_INSTALLED_TYPES,
    paths: Object.fromEntries(
      Object.entries(ImportAliases.tsconfigPaths).map(([pattern, targets]) => [
        pattern,
        targets.map((target) => join(projectRoot, target)),
      ]),
    ),
  };
}

export function loadCompilerConfig(projectRoot: string): {
  fileNames: string[];
  options: ts.CompilerOptions;
} {
  const configPath = ts.findConfigFile(projectRoot, ts.sys.fileExists, "tsconfig.json");
  if (configPath) {
    const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!configFile.error) {
      const parsed = ts.parseJsonConfigFileContent(
        configFile.config,
        ts.sys,
        projectRoot,
      );
      return {
        fileNames: parsed.fileNames,
        // `noCheck` makes `tsc` faster, but would hide type errors here.
        options: { ...parsed.options, noEmit: true, noCheck: false },
      };
    }
  }

  const fileNames: string[] = [];
  collectTypeScriptFiles(projectRoot, fileNames);
  return {
    fileNames,
    options: createDefaultOptions(projectRoot),
  };
}

function isProjectSourceFile(file: ts.SourceFile, resolvedRoot: string): boolean {
  if (file.isDeclarationFile) {
    return false;
  }
  const normalizedFile = normalize(file.fileName);
  const rel = relative(resolvedRoot, normalizedFile);
  if (rel.startsWith("..") || rel.split(sep).includes("node_modules")) {
    return false;
  }
  return true;
}

export function createProjectProgram(projectRoot: string): RuleContext {
  const resolvedRoot = resolve(projectRoot);
  const { fileNames, options } = loadCompilerConfig(resolvedRoot);
  return toRuleContext(ts.createProgram(fileNames, options), resolvedRoot, options);
}

export function toRuleContext(
  program: ts.Program,
  resolvedRoot: string,
  options: ts.CompilerOptions,
): RuleContext {
  const checker = program.getTypeChecker();
  const sourceFiles = program
    .getSourceFiles()
    .filter((file) => isProjectSourceFile(file, resolvedRoot));

  return {
    program,
    checker,
    projectRoot: resolvedRoot,
    compilerOptions: options,
    sourceFiles,
  };
}

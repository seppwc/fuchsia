import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import type ts from "typescript";
import { TEST_FILE, type CheckRule, type Diagnostic, type RuleContext } from "../program";
import { createDiagnostic, findModuleReferences, resolveImportTarget } from "./ast-helpers";

const RULE_NAME = "import-paths";
const MAX_PARENT_STEPS = 1;
const CONTEXT_OF_SOURCE_PATH = /^contexts\/([^/]+)\//;
const PATHS_FIX = `Set "paths": ${JSON.stringify(ImportAliases.tsconfigPaths)} in the compilerOptions of tsconfig.json.`;

interface Violation {
  readonly message: string;
  readonly fix: string;
}

/** The path from `src/`, with forward slashes, or `null` for a file that is not in it. */
function toSourcePath(filePath: string, { projectRoot }: RuleContext): string | null {
  const path = relative(join(projectRoot, "src"), filePath);
  const isOutside = path === "" || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
  return isOutside ? null : path.split(sep).join("/");
}

function describeAliasFix(sourcePath: string): string {
  return `Import "${ImportAliases.fromSourcePath(sourcePath)}" instead.`;
}

function describeAliasViolation(
  specifier: string,
  sourcePath: string,
  fromFile: string,
  ctx: RuleContext,
): Violation | null {
  const target = join(ctx.projectRoot, "src", sourcePath);
  const targetPath = toSourcePath(target, ctx);
  if (specifier.split("/").some((segment) => segment === "." || segment === "..")) {
    return {
      message: `"${specifier}" must not contain "." or ".." after its alias.`,
      fix: targetPath ? describeAliasFix(targetPath) : "Import a file in src/.",
    };
  }
  const shortest = ImportAliases.fromSourcePath(sourcePath);
  if (shortest !== specifier) {
    return {
      message: specifier.startsWith("@/")
        ? `"${specifier}" must name only the context, without its index.ts.`
        : `"${specifier}" must use the alias for src/contexts/.`,
      fix: describeAliasFix(sourcePath),
    };
  }
  const expectedTarget = resolveImportTarget(target, fromFile, ctx);
  const isMapped =
    expectedTarget === null || resolveImportTarget(specifier, fromFile, ctx) === expectedTarget;
  return isMapped
    ? null
    : { message: `tsconfig.json does not resolve "${specifier}" to a file in src/.`, fix: PATHS_FIX };
}

function describeRelativeViolation(
  specifier: string,
  fromFile: string,
  ctx: RuleContext,
): Violation | null {
  const targetPath = toSourcePath(resolve(dirname(fromFile), specifier), ctx);
  // No alias reaches a file outside src/, such as package.json.
  if (targetPath === null) {
    return null;
  }
  if (specifier.split("/").filter((segment) => segment === "..").length > MAX_PARENT_STEPS) {
    return {
      message: `"${specifier}" goes up more than one folder.`,
      fix: describeAliasFix(targetPath),
    };
  }
  const context = toSourcePath(fromFile, ctx)?.match(CONTEXT_OF_SOURCE_PATH)?.[1];
  if (context !== undefined && !targetPath.startsWith(`contexts/${context}/`)) {
    return {
      message: `"${specifier}" leaves the context "${context}" with a relative path.`,
      fix: describeAliasFix(targetPath),
    };
  }
  return null;
}

function describeViolation(
  specifier: string,
  fromFile: string,
  ctx: RuleContext,
): Violation | null {
  const aliasedPath = ImportAliases.toSourcePath(specifier);
  if (aliasedPath !== null) {
    return describeAliasViolation(specifier, aliasedPath, fromFile, ctx);
  }
  if (/^\.\.?(\/|$)/.test(specifier)) {
    return describeRelativeViolation(specifier, fromFile, ctx);
  }
  const target = resolveImportTarget(specifier, fromFile, ctx);
  const targetPath = target && toSourcePath(target, ctx);
  return targetPath
    ? {
        message: `"${specifier}" is a file in src/, but uses neither a relative path nor "@/" or "~/".`,
        fix: describeAliasFix(targetPath),
      }
    : null;
}

function checkFile(sourceFile: ts.SourceFile, ctx: RuleContext): Diagnostic[] {
  const { fileName } = sourceFile;
  if (toSourcePath(fileName, ctx) === null || TEST_FILE.test(fileName)) {
    return [];
  }
  return findModuleReferences(sourceFile).flatMap(({ node, specifier }) => {
    const violation = specifier === null ? null : describeViolation(specifier, fileName, ctx);
    return violation
      ? [createDiagnostic(sourceFile, node, RULE_NAME, violation.message, violation.fix)]
      : [];
  });
}

/** Limits relative imports to nearby files, so that a path shows when it leaves the context. */
export const importPathsRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => checkFile(sourceFile, ctx));

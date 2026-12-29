import { ContextLayout, SiteLayout, type ParsedContextLocation } from "fuchsiajs";
import type ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  isProjectFile,
  resolveImportTarget,
} from "./ast-helpers";

const RULE_NAME = "context-boundary";

interface Violation {
  readonly message: string;
  readonly fix: string;
}

function describeContextViolation(
  from: ParsedContextLocation,
  targetFile: string,
  ctx: RuleContext,
): Violation | null {
  if (ContextLayout.isRolesFile(targetFile, ctx.projectRoot)) {
    return ContextLayout.mayImportRoles(from.layer)
      ? null
      : {
          message: `Layer "${from.layer}" in context "${from.context}" cannot import roles.`,
          fix: "Decide who may do something with the access of an operation or a page, or in a guard().",
        };
  }
  if (SiteLayout.isSiteFile(targetFile, ctx.projectRoot)) {
    return {
      message: `Context "${from.context}" cannot import from src/pages/, whose pages belong to no context.`,
      fix: "Move what the context needs into one of its own layers.",
    };
  }
  const to = ContextLayout.parseLocation(targetFile, ctx.projectRoot);
  if (!to) {
    return from.layer === "adapters" || !isProjectFile(targetFile, ctx)
      ? null
      : {
          message: `Layer "${from.layer}" in context "${from.context}" cannot import a project file outside the context layout; only adapters may.`,
          fix: "Move the file into a layer of this context, or put it behind a port and import it from the adapter.",
        };
  }

  const sameContext = from.context === to.context;
  if (ContextLayout.isImportAllowed(from.layer, to.layer, sameContext)) {
    return null;
  }
  return sameContext
    ? {
        message: `Layer "${from.layer}" in context "${from.context}" cannot import from "${to.layer}".`,
        fix: `Move shared types or logic to an allowed layer for "${from.layer}", or pass dependencies through ports.`,
      }
    : {
        message: `Cross-context import from "${from.context}/${from.layer}" to "${to.context}/${to.layer}" is forbidden; only subscribers and sagas may import another context's events.ts.`,
        fix: `Import only "@/${to.context}/events.ts" from a subscriber or saga file, or duplicate needed read models locally.`,
      };
}

function describeSiteViolation(targetFile: string, ctx: RuleContext): Violation | null {
  const isAllowed =
    ContextLayout.isRolesFile(targetFile, ctx.projectRoot) ||
    SiteLayout.isSiteFile(targetFile, ctx.projectRoot) ||
    !isProjectFile(targetFile, ctx);
  return isAllowed
    ? null
    : {
        message: "src/pages/ may import only src/access/roles.ts and its own files from the project.",
        fix: "Move the page to the pages/ folder of the context that it needs something from.",
      };
}

/** How to check the imports of a file, or `null` if it may import anything. */
function findImportCheck(
  { fileName }: ts.SourceFile,
  ctx: RuleContext,
): ((targetFile: string) => Violation | null) | null {
  if (SiteLayout.isSiteFile(fileName, ctx.projectRoot)) {
    return (targetFile) => describeSiteViolation(targetFile, ctx);
  }
  const from = ContextLayout.parseLocation(fileName, ctx.projectRoot);
  return from && ((targetFile) => describeContextViolation(from, targetFile, ctx));
}

export const contextBoundaryRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const describeViolation = findImportCheck(sourceFile, ctx);
    if (!describeViolation) {
      continue;
    }

    for (const { node, specifier } of findModuleReferences(sourceFile)) {
      if (specifier === null) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            RULE_NAME,
            "Imports with a computed path cannot be checked.",
            "Import the module with a string literal path.",
          ),
        );
        continue;
      }
      const targetFile = resolveImportTarget(specifier, sourceFile.fileName, ctx);
      const violation = targetFile && describeViolation(targetFile);
      if (violation) {
        diagnostics.push(
          createDiagnostic(sourceFile, node, RULE_NAME, violation.message, violation.fix),
        );
      }
    }
  }

  return diagnostics;
};

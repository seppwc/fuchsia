import { ContextLayout, SiteLayout, type ParsedContextLocation } from "fuchsiajs/internal";
import type ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext, Version } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  isProjectFile,
  resolveImportTarget,
} from "./ast-helpers";
import { findIndirectContextImport } from "./contracts/indirect-imports";

const RULE_NAME = "context-boundary";
const EVENTS_FILE_FAILS_FROM: Version = "1.0.0";

interface Violation {
  readonly message: string;
  readonly fix: string;
  readonly failsFrom?: Version;
}

/** Until the events of a context are only in its contract, subscribers may import both files. */
function describeEventsFileViolation(context: string): Violation {
  return {
    message: `Import events of "${context}" from "@/${context}", not from its events.ts.`,
    fix: `Add the event to the events of the contract() in src/contexts/${context}/index.ts, and use it as "<Contract>.events.<Event>".`,
    failsFrom: EVENTS_FILE_FAILS_FROM,
  };
}

/** A file outside the contexts must not give an adapter what it may not import itself. */
function describeIndirectViolation(
  { context }: ParsedContextLocation,
  targetFile: string,
  ctx: RuleContext,
): Violation | null {
  const found = findIndirectContextImport(targetFile, context, ctx);
  return (
    found && {
      message: `Context "${context}" reaches context "${found.context}" through ${found.path.join(" → ")}.`,
      fix: `Call the contract() of "${found.context}" in the adapter, imported from "@/${found.context}", and keep files of a context out of what adapters share.`,
    }
  );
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
  if (ContextLayout.isSharedFile(targetFile, ctx.projectRoot)) {
    return null;
  }
  if (SiteLayout.isSiteFile(targetFile, ctx.projectRoot)) {
    return {
      message: `Context "${from.context}" cannot import from src/pages/, whose pages belong to no context.`,
      fix: "Move what the context needs into one of its own layers.",
    };
  }
  const to = ContextLayout.parseLocation(targetFile, ctx.projectRoot);
  if (!to) {
    if (from.layer === "adapters") {
      return describeIndirectViolation(from, targetFile, ctx);
    }
    return !isProjectFile(targetFile, ctx)
      ? null
      : {
          message: `Layer "${from.layer}" in context "${from.context}" cannot import a project file outside the context layout; only adapters may.`,
          fix: "Put code without I/O in a layer of this context, or in src/shared/ if other contexts need it. Put the rest behind a port, and import it from the adapter.",
        };
  }

  const sameContext = from.context === to.context;
  if (ContextLayout.isImportAllowed(from.layer, to.layer, sameContext)) {
    return sameContext || to.layer !== "events" ? null : describeEventsFileViolation(to.context);
  }
  return sameContext
    ? {
        message: `Layer "${from.layer}" in context "${from.context}" cannot import from "${to.layer}".`,
        fix: `Move shared types or logic to an allowed layer for "${from.layer}", or pass dependencies through ports.`,
      }
    : {
        message: `Cross-context import from "${from.context}/${from.layer}" to "${to.context}/${to.layer}" is forbidden; only adapters, subscribers, and sagas may import another context, and only its index.ts.`,
        fix: `To get data, declare a port in "${from.context}", and call the contract() of "${to.context}", imported from "@/${to.context}", in its adapter. To react to something, subscribe to an event of that contract().`,
      };
}

function describeSiteViolation(targetFile: string, ctx: RuleContext): Violation | null {
  const isAllowed =
    ContextLayout.isRolesFile(targetFile, ctx.projectRoot) ||
    ContextLayout.isSharedFile(targetFile, ctx.projectRoot) ||
    SiteLayout.isSiteFile(targetFile, ctx.projectRoot) ||
    !isProjectFile(targetFile, ctx);
  return isAllowed
    ? null
    : {
        message: "src/pages/ may import only src/access/roles.ts, src/shared/, and its own files from the project.",
        fix: "Move the page to the pages/ folder of the context that it needs something from.",
      };
}

/** Every context can import these files, so they must not give them access to anything else. */
function describeSharedViolation(targetFile: string, ctx: RuleContext): Violation | null {
  return ContextLayout.isSharedFile(targetFile, ctx.projectRoot) || !isProjectFile(targetFile, ctx)
    ? null
    : {
        message: "src/shared/ may import only its own files from the project.",
        fix: "Pass what the shared code needs as an argument, or move the code to the context that needs it.",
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
  if (ContextLayout.isSharedFile(fileName, ctx.projectRoot)) {
    return (targetFile) => describeSharedViolation(targetFile, ctx);
  }
  const from = ContextLayout.parseLocation(fileName, ctx.projectRoot);
  return from && ((targetFile) => describeContextViolation(from, targetFile, ctx));
}

/** A file outside the project, such as `../../../../../lib/io.ts`, is not checked at all. */
function describeOutsideViolation(
  { fileName }: ts.SourceFile,
  specifier: string,
  targetFile: string,
  ctx: RuleContext,
): Violation | null {
  const isAdapter = ContextLayout.parseLocation(fileName, ctx.projectRoot)?.layer === "adapters";
  // The rules about packages check the other specifiers.
  return isAdapter || !specifier.startsWith(".") || isProjectFile(targetFile, ctx)
    ? null
    : {
        message: `"${specifier}" is outside the project, where the rules do not apply; only adapters may import it.`,
        fix: "Put code without I/O in src/shared/. Put the rest behind a port, and import it from the adapter.",
      };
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
      const violation =
        targetFile &&
        (describeOutsideViolation(sourceFile, specifier, targetFile, ctx) ??
          describeViolation(targetFile));
      if (violation) {
        const { message, fix, ...expiry } = violation;
        diagnostics.push({
          ...createDiagnostic(sourceFile, node, RULE_NAME, message, fix),
          ...expiry,
        });
      }
    }
  }

  return diagnostics;
};

import { ContextLayout } from "@fuchsiajs/core";
import ts from "typescript";
import type { CheckRule, Diagnostic } from "../program";
import { createDiagnostic, resolveImportTarget } from "./ast-helpers";

export const contextBoundaryRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const fromLocation = ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot);
    if (!fromLocation) {
      continue;
    }

    for (const statement of sourceFile.statements) {
      let moduleSpecifier: ts.Expression | undefined;
      if (ts.isImportDeclaration(statement)) {
        moduleSpecifier = statement.moduleSpecifier;
      } else if (ts.isExportDeclaration(statement)) {
        moduleSpecifier = statement.moduleSpecifier;
      }

      if (!moduleSpecifier || !ts.isStringLiteral(moduleSpecifier)) {
        continue;
      }

      const targetFile = resolveImportTarget(
        moduleSpecifier.text,
        sourceFile.fileName,
        ctx,
      );
      if (!targetFile) {
        continue;
      }

      const toLocation = ContextLayout.parseLocation(targetFile, ctx.projectRoot);
      if (!toLocation) {
        continue;
      }

      const sameContext = fromLocation.context === toLocation.context;
      if (ContextLayout.isImportAllowed(fromLocation.layer, toLocation.layer, sameContext)) {
        continue;
      }

      const message = sameContext
        ? `Layer "${fromLocation.layer}" in context "${fromLocation.context}" cannot import from "${toLocation.layer}".`
        : `Cross-context import from "${fromLocation.context}/${fromLocation.layer}" to "${toLocation.context}/${toLocation.layer}" is forbidden; only policies may import another context's events.ts.`;

      const fix = sameContext
        ? `Move shared types or logic to an allowed layer for "${fromLocation.layer}", or pass dependencies through ports.`
        : `Import only "${toLocation.context}/events" from a policy file, or duplicate needed read models locally.`;

      diagnostics.push(
        createDiagnostic(sourceFile, statement, "context-boundary", message, fix),
      );
    }
  }

  return diagnostics;
};

import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  forEachDescendant,
  getFunctionProperty,
  getPropertyByName,
  getPropertyType,
  unwrapExpression,
} from "./ast-helpers";

function isWritePortType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const kindType = getPropertyType(type, "kind", checker);
  if (!kindType) {
    return false;
  }
  if (kindType.isStringLiteral()) {
    return kindType.value === "write";
  }
  if (kindType.isUnion()) {
    return kindType.types.some(
      (member) => member.isStringLiteral() && member.value === "write",
    );
  }
  return false;
}

function isRepositoryType(type: ts.Type, checker: ts.TypeChecker): boolean {
  return (
    isWritePortType(type, checker) &&
    type.getProperty("aggregate") !== undefined
  );
}

function isBoundRepositoryType(
  type: ts.Type,
  checker: ts.TypeChecker,
): boolean {
  const saveType = getPropertyType(type, "save", checker);
  if (!saveType) {
    return false;
  }
  for (const signature of saveType.getCallSignatures()) {
    const firstParam = signature.parameters[0];
    if (!firstParam || !signature.declaration) {
      continue;
    }
    const firstParamType = checker.getTypeOfSymbolAtLocation(
      firstParam,
      signature.declaration,
    );
    if (
      firstParamType.getProperty("__aggregate") !== undefined &&
      firstParamType.getProperty("state") !== undefined &&
      firstParamType.getProperty("version") !== undefined
    ) {
      return true;
    }
  }
  return false;
}

interface UsesPortEntry {
  readonly node: ts.Node;
  readonly key: string;
  readonly type: ts.Type;
}

function extractUsesPortEntries(
  config: ts.ObjectLiteralExpression,
  ctx: RuleContext,
): UsesPortEntry[] {
  const entries: UsesPortEntry[] = [];
  const usesProp = getPropertyByName(config, "uses");
  if (!usesProp) {
    return entries;
  }

  let usesExpr: ts.Expression | undefined;
  if (ts.isPropertyAssignment(usesProp)) {
    usesExpr = unwrapExpression(usesProp.initializer);
  } else if (ts.isShorthandPropertyAssignment(usesProp)) {
    usesExpr = usesProp.name;
  }
  if (!usesExpr) {
    return entries;
  }

  if (ts.isObjectLiteralExpression(usesExpr)) {
    for (const prop of usesExpr.properties) {
      let keyName: string | undefined;
      let valueNode: ts.Node | undefined;
      if (
        ts.isPropertyAssignment(prop) &&
        (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
      ) {
        keyName = prop.name.text;
        valueNode = unwrapExpression(prop.initializer);
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        keyName = prop.name.text;
        valueNode = prop.name;
      }
      if (!keyName || !valueNode) {
        continue;
      }
      entries.push({
        node: prop,
        key: keyName,
        type: ctx.checker.getTypeAtLocation(valueNode),
      });
    }
    return entries;
  }

  const usesType = ctx.checker.getTypeAtLocation(usesExpr);
  for (const sym of usesType.getProperties()) {
    entries.push({
      node: usesProp,
      key: sym.name,
      type: ctx.checker.getTypeOfSymbolAtLocation(sym, usesExpr),
    });
  }
  return entries;
}

function checkReadPortOnly(
  sourceFile: ts.SourceFile,
  kind: string,
  config: ts.ObjectLiteralExpression,
  ctx: RuleContext,
  diagnostics: Diagnostic[],
): void {
  for (const entry of extractUsesPortEntries(config, ctx)) {
    if (isWritePortType(entry.type, ctx.checker)) {
      const portKindLabel = isRepositoryType(entry.type, ctx.checker)
        ? "repository"
        : "write port";
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          entry.node,
          "read-port-only",
          `${kind}() uses.${entry.key} must be a readPort; ${portKindLabel}s are forbidden in ${kind}().`,
          `Replace uses.${entry.key} with a readPort() or move the mutation to a command().`,
        ),
      );
    }
  }
}

function checkSingleSave(
  sourceFile: ts.SourceFile,
  config: ts.ObjectLiteralExpression,
  ctx: RuleContext,
  diagnostics: Diagnostic[],
): void {
  const hasRepository = extractUsesPortEntries(config, ctx).some((entry) =>
    isRepositoryType(entry.type, ctx.checker),
  );
  if (!hasRepository) {
    return;
  }

  const runNode = getFunctionProperty(config, "run");
  if (!runNode || !runNode.body) {
    return;
  }

  const saveCalls: ts.CallExpression[] = [];
  forEachDescendant(runNode.body, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "save"
    ) {
      const targetType = ctx.checker.getTypeAtLocation(
        node.expression.expression,
      );
      if (
        isRepositoryType(targetType, ctx.checker) ||
        isBoundRepositoryType(targetType, ctx.checker)
      ) {
        saveCalls.push(node);
      }
    }
  });

  for (const extraSave of saveCalls.slice(1)) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        extraSave,
        "single-save",
        "A command or subscriber may save at most one aggregate per run().",
        "Save only the primary aggregate here and trigger secondary aggregate updates via domain events and subscribers.",
      ),
    );
  }
}

/** Limits which ports a definition may use, and saves to one per `run()`. */
export const portUsageRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    for (const { kind, config } of findDefinitions(sourceFile, [
      "query",
      "guard",
      "page",
    ])) {
      checkReadPortOnly(sourceFile, kind, config, ctx, diagnostics);
    }
    for (const { config } of findDefinitions(sourceFile, [
      "command",
      "subscriber",
    ])) {
      checkSingleSave(sourceFile, config, ctx, diagnostics);
    }
  }

  return diagnostics;
};

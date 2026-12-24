import { builtinModules } from "node:module";
import { ContextLayout } from "@fuchsiajs/core";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findCallConfigObjects,
  getFunctionProperty,
  getPropertyByName,
  getRunFunction,
  unwrapExpression,
} from "./ast-helpers";

const NODE_BUILTINS = new Set<string>(builtinModules);

const FORBIDDEN_DOMAIN_CALLS = new Set<string>([
  "fetch",
  "setTimeout",
  "setInterval",
  "setImmediate",
]);

const FORBIDDEN_DOMAIN_CONSTRUCTORS = new Set<string>([
  "WebSocket",
  "XMLHttpRequest",
  "EventSource",
]);

function isNodeBuiltinSpecifier(specifier: string): boolean {
  return specifier.startsWith("node:") || NODE_BUILTINS.has(specifier);
}

function checkDomainIo(sourceFile: ts.SourceFile, ctx: RuleContext, diagnostics: Diagnostic[]): void {
  const location = ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot);
  if (!location || location.layer !== "domain") {
    return;
  }

  for (const stmt of sourceFile.statements) {
    if (
      (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const specifier = stmt.moduleSpecifier.text;
      if (isNodeBuiltinSpecifier(specifier)) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            stmt,
            "no-domain-io",
            `Domain modules must not import Node built-in module "${specifier}".`,
            "Move I/O behind a port in ports/ and implement it in adapters/.",
          ),
        );
      }
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0]!) &&
        isNodeBuiltinSpecifier(node.arguments[0]!.text)
      ) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            "no-domain-io",
            `Domain modules must not require Node built-in module "${node.arguments[0]!.text}".`,
            "Move I/O behind a port in ports/ and implement it in adapters/.",
          ),
        );
      } else if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0]!) &&
        isNodeBuiltinSpecifier(node.arguments[0]!.text)
      ) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            "no-domain-io",
            `Domain modules must not dynamically import Node built-in module "${node.arguments[0]!.text}".`,
            "Move I/O behind a port in ports/ and implement it in adapters/.",
          ),
        );
      } else if (
        ts.isIdentifier(node.expression) &&
        FORBIDDEN_DOMAIN_CALLS.has(node.expression.text)
      ) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            "no-domain-io",
            `Domain modules must not call "${node.expression.text}()".`,
            "Move network or timer calls to an adapter and pass results or ports into domain.",
          ),
        );
      } else if (ts.isPropertyAccessExpression(node.expression)) {
        const obj = node.expression.expression;
        const prop = node.expression.name.text;
        if (ts.isIdentifier(obj) && obj.text === "Date" && prop === "now") {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              node,
              "no-domain-io",
              "Domain modules must not call Date.now(); inject time as an input.",
              "Pass the current timestamp as a parameter from the operation or a clock port.",
            ),
          );
        } else if (ts.isIdentifier(obj) && obj.text === "Math" && prop === "random") {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              node,
              "no-domain-io",
              "Domain modules must not call Math.random(); inject randomness or IDs as inputs.",
              "Pass generated IDs or random values from the operation or an ID generator port.",
            ),
          );
        } else if (ts.isIdentifier(obj) && obj.text === "performance" && prop === "now") {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              node,
              "no-domain-io",
              "Domain modules must not call performance.now(); inject time as an input.",
              "Pass the current timestamp as a parameter from the operation or a clock port.",
            ),
          );
        } else if (
          ts.isIdentifier(obj) &&
          obj.text === "crypto" &&
          (prop === "randomUUID" || prop === "getRandomValues")
        ) {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              node,
              "no-domain-io",
              `Domain modules must not call crypto.${prop}(); inject IDs or randomness as inputs.`,
              "Pass generated IDs or random values from the operation or an ID generator port.",
            ),
          );
        } else if (ts.isIdentifier(obj) && obj.text === "globalThis" && FORBIDDEN_DOMAIN_CALLS.has(prop)) {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              node,
              "no-domain-io",
              `Domain modules must not call "globalThis.${prop}()".`,
              "Move network or timer calls to an adapter and pass results or ports into domain.",
            ),
          );
        }
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      if (
        node.expression.text === "Date" &&
        (!node.arguments || node.arguments.length === 0)
      ) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            "no-domain-io",
            "Domain modules must not call new Date() without arguments; inject time as an input.",
            "Pass the current Date or timestamp from the operation or a clock port.",
          ),
        );
      } else if (FORBIDDEN_DOMAIN_CONSTRUCTORS.has(node.expression.text)) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            "no-domain-io",
            `Domain modules must not instantiate "${node.expression.text}".`,
            "Move network clients behind a port in ports/ and implement them in adapters/.",
          ),
        );
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "process"
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "no-domain-io",
          `Domain modules must not access "process.${node.name.text}".`,
          "Pass configuration or environment values into the domain from adapters/operations.",
        ),
      );
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);
}

function isWritePortType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const kindType = checker.getTypeOfPropertyOfType(type, "kind");
  if (!kindType) {
    return false;
  }
  if (kindType.isStringLiteral()) {
    return kindType.value === "write";
  }
  if (kindType.isUnion()) {
    return kindType.types.some((member) => member.isStringLiteral() && member.value === "write");
  }
  return false;
}

function isRepositoryType(type: ts.Type, checker: ts.TypeChecker): boolean {
  return isWritePortType(type, checker) && type.getProperty("aggregate") !== undefined;
}

function isBoundRepositoryType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const saveType = checker.getTypeOfPropertyOfType(type, "save");
  if (!saveType) {
    return false;
  }
  for (const signature of saveType.getCallSignatures()) {
    const firstParam = signature.parameters[0];
    if (!firstParam || !signature.declaration) {
      continue;
    }
    const firstParamType = checker.getTypeOfSymbolAtLocation(firstParam, signature.declaration);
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

  const runNode = getRunFunction(config);
  if (!runNode || !runNode.body) {
    return;
  }

  const saveCalls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "save"
    ) {
      const targetType = ctx.checker.getTypeAtLocation(node.expression.expression);
      if (isRepositoryType(targetType, ctx.checker) || isBoundRepositoryType(targetType, ctx.checker)) {
        saveCalls.push(node);
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(runNode.body, visit);

  for (const extraSave of saveCalls.slice(1)) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        extraSave,
        "single-save",
        "Commands may save at most one aggregate per run().",
        "Save only the primary aggregate in this command and trigger secondary aggregate updates via domain events and policies.",
      ),
    );
  }
}

function checkPageLoadActorRole(
  sourceFile: ts.SourceFile,
  config: ts.ObjectLiteralExpression,
  diagnostics: Diagnostic[],
): void {
  const loadNode = getFunctionProperty(config, "load");
  if (!loadNode || !loadNode.body) {
    return;
  }

  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "role" &&
      ((ts.isIdentifier(node.expression) && node.expression.text === "actor") ||
        (ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === "actor"))
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "operation-rules",
          "Do not inspect 'actor.role' inside page load(); express role requirements via 'access'.",
          "Move the role check to the page's 'access' property or a guard().",
        ),
      );
    }
    ts.forEachChild(node, visit);
  };

  ts.forEachChild(loadNode.body, visit);
}

const OPERATION_AND_PAGE_CALLEES = new Set(["command", "query", "page", "guard"]);

export const domainAndPortsRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    checkDomainIo(sourceFile, ctx, diagnostics);

    for (const { kind, config } of findCallConfigObjects(sourceFile, OPERATION_AND_PAGE_CALLEES)) {
      if (kind === "query" || kind === "guard") {
        checkReadPortOnly(sourceFile, kind, config, ctx, diagnostics);
      } else if (kind === "page") {
        checkReadPortOnly(sourceFile, kind, config, ctx, diagnostics);
        checkPageLoadActorRole(sourceFile, config, diagnostics);
      } else if (kind === "command") {
        checkSingleSave(sourceFile, config, ctx, diagnostics);
      }
    }
  }

  return diagnostics;
};

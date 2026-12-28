import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  findModuleReferences,
  forEachDescendant,
  getFunctionProperty,
  getPropertyByName,
  getPropertyType,
  HANDLER_BY_KIND,
  resolveImportTarget,
  unwrapExpression,
  type Definition,
} from "./ast-helpers";

const RULE_NAME = "operation-rules";
const SHARED_BEHAVIOR_FIX =
  "Extract shared behavior into domain aggregates/services or trigger follow-up work via domain events and subscribers.";

function isOperationKindType(type: ts.Type): boolean {
  if (type.isStringLiteral()) {
    return type.value === "command" || type.value === "query";
  }
  if (type.isUnion()) {
    return (
      type.types.length > 0 &&
      type.types.every(
        (member) =>
          member.isStringLiteral() &&
          (member.value === "command" || member.value === "query"),
      )
    );
  }
  return false;
}

function isOperationType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const kindSymbol = type.getProperty("kind");
  const runSymbol = type.getProperty("run");
  if (!kindSymbol || !runSymbol) {
    return false;
  }

  const kindType = getPropertyType(type, "kind", checker);
  const runType = getPropertyType(type, "run", checker);
  if (!kindType || !runType) {
    return false;
  }

  return isOperationKindType(kindType) && runType.getCallSignatures().length > 0;
}

function isActor(node: ts.Node | undefined): boolean {
  if (!node) {
    return false;
  }
  const target = ts.isExpression(node) ? unwrapExpression(node) : node;
  return (
    (ts.isIdentifier(target) && target.text === "actor") ||
    (ts.isPropertyAccessExpression(target) && target.name.text === "actor")
  );
}

function bindsRole(name: ts.BindingName): boolean {
  return (
    ts.isObjectBindingPattern(name) &&
    name.elements.some((element) => (element.propertyName ?? element.name).getText() === "role")
  );
}

function readsActorRole(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === "role" && isActor(node.expression);
  }
  if (ts.isElementAccessExpression(node)) {
    const key = node.argumentExpression;
    return ts.isStringLiteralLike(key) && key.text === "role" && isActor(node.expression);
  }
  if (ts.isVariableDeclaration(node)) {
    return isActor(node.initializer) && bindsRole(node.name);
  }
  return ts.isBindingElement(node) && isActor(node.propertyName) && bindsRole(node.name);
}

function callsOperation(node: ts.Node, checker: ts.TypeChecker): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "run" &&
    isOperationType(checker.getTypeAtLocation(node.expression.expression), checker)
  );
}

function checkOperationImports(sourceFile: ts.SourceFile, ctx: RuleContext): Diagnostic[] {
  return findModuleReferences(sourceFile)
    .filter(({ specifier }) => {
      const target = specifier && resolveImportTarget(specifier, sourceFile.fileName, ctx);
      return target && ContextLayout.parseOperationPath(target) !== null;
    })
    .map(({ node }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        "Operations must not import or call other operations.",
        SHARED_BEHAVIOR_FIX,
      ),
    );
}

function checkRequiredProperties(
  sourceFile: ts.SourceFile,
  { kind, config }: Definition,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  if (!getPropertyByName(config, "access")) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        config,
        RULE_NAME,
        `${kind}() is missing the required 'access' property.`,
        "Add 'access: roles.any(\"<role>\")', a guard(), or 'access: \"public\"' if anyone may call it.",
      ),
    );
  }

  const examples = getPropertyByName(config, "examples");
  const isEmpty =
    examples &&
    ts.isPropertyAssignment(examples) &&
    ts.isArrayLiteralExpression(examples.initializer) &&
    examples.initializer.elements.length === 0;
  if (!examples || isEmpty) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        examples ?? config,
        RULE_NAME,
        `${kind}() is missing the required 'examples' entries.`,
        "Add at least one example to 'examples: [{ name, input, expect }]'.",
      ),
    );
  }
  return diagnostics;
}

function checkHandler(
  sourceFile: ts.SourceFile,
  { kind, config }: Definition,
  ctx: RuleContext,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const handlerName = HANDLER_BY_KIND[kind];
  const handler = getFunctionProperty(config, handlerName);
  if (!handler) {
    return diagnostics;
  }

  forEachDescendant(handler, (node) => {
    if (readsActorRole(node)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `Do not inspect 'actor.role' inside ${handlerName}(); express role requirements via 'access'.`,
          "Move the role check to the 'access' property or a guard().",
        ),
      );
    }
    if (callsOperation(node, ctx.checker)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          "Operations must not call another operation's run().",
          SHARED_BEHAVIOR_FIX,
        ),
      );
    }
  });
  return diagnostics;
}

export const operationRulesRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => {
    const isOperationFile = ContextLayout.parseOperationPath(sourceFile.fileName) !== null;
    return [
      ...(isOperationFile ? checkOperationImports(sourceFile, ctx) : []),
      ...findDefinitions(sourceFile, ["command", "query", "page"]).flatMap((definition) => [
        ...checkRequiredProperties(sourceFile, definition),
        ...checkHandler(sourceFile, definition, ctx),
      ]),
    ];
  });

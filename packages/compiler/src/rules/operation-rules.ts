import { ContextLayout } from "@fuchsiajs/core";
import ts from "typescript";
import type { CheckRule, Diagnostic } from "../program";
import {
  createDiagnostic,
  findOperationConfigObjects,
  getPropertyByName,
  getRunFunction,
  resolveImportTarget,
} from "./ast-helpers";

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

  const kindType = checker.getTypeOfPropertyOfType(type, "kind");
  const runType = checker.getTypeOfPropertyOfType(type, "run");
  if (!kindType || !runType) {
    return false;
  }

  return isOperationKindType(kindType) && runType.getCallSignatures().length > 0;
}

export const operationRulesRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const isOperationFile = ContextLayout.parseOperationPath(sourceFile.fileName) !== null;
    if (!isOperationFile) {
      continue;
    }

    for (const stmt of sourceFile.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const target = resolveImportTarget(stmt.moduleSpecifier.text, sourceFile.fileName, ctx);
        if (target && ContextLayout.parseOperationPath(target) !== null) {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              stmt,
              "operation-rules",
              "Operations must not import or call other operations.",
              "Extract shared behavior into domain aggregates/services or trigger follow-up work via domain events and policies.",
            ),
          );
        }
      }
    }

    for (const configObj of findOperationConfigObjects(sourceFile)) {
      if (!getPropertyByName(configObj, "access")) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            configObj,
            "operation-rules",
            "Operation is missing required 'access' property.",
            "Add 'access: roles.<role>', 'access: roles.public', or a guard() to the operation.",
          ),
        );
      }

      const examplesProp = getPropertyByName(configObj, "examples");
      const hasEmptyExamples =
        examplesProp &&
        ts.isPropertyAssignment(examplesProp) &&
        ts.isArrayLiteralExpression(examplesProp.initializer) &&
        examplesProp.initializer.elements.length === 0;
      if (!examplesProp || hasEmptyExamples) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            examplesProp ?? configObj,
            "operation-rules",
            "Operation is missing required 'examples' entries.",
            "Add at least one example to 'examples: [{ name, input, expect }]'.",
          ),
        );
      }

      const runNode = getRunFunction(configObj);
      if (runNode && runNode.body) {
        const checkRun = (node: ts.Node): void => {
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
                "Do not inspect 'actor.role' inside run(); express role requirements via 'access'.",
                "Move the role check to the operation's 'access' property or a guard().",
              ),
            );
          }

          if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === "run"
          ) {
            const targetType = ctx.checker.getTypeAtLocation(node.expression.expression);
            if (isOperationType(targetType, ctx.checker)) {
              diagnostics.push(
                createDiagnostic(
                  sourceFile,
                  node,
                  "operation-rules",
                  "Operations must not call another operation's run().",
                  "Extract shared behavior into domain aggregates/services or trigger follow-up work via domain events and policies.",
                ),
              );
            }
          }
          ts.forEachChild(node, checkRun);
        };
        ts.forEachChild(runNode.body, checkRun);
      }
    }
  }

  return diagnostics;
};

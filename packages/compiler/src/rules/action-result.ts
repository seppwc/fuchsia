import ts from "typescript";
import type { CheckRule } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  forEachDescendant,
  getFunctionProperty,
  getPropertyType,
  unwrapExpression,
} from "./ast-helpers";

const RULE_NAME = "checked-action-result";

/** Whether the call runs an aggregate action that can return a failure. */
function isFallibleAction(call: ts.CallExpression, checker: ts.TypeChecker): boolean {
  if (!ts.isPropertyAccessExpression(call.expression)) {
    return false;
  }
  const receiver = call.expression.expression;
  const receiverType = checker.getNonNullableType(checker.getTypeAtLocation(receiver));
  if (!checker.getPropertyOfType(receiverType, "__aggregate")) {
    return false;
  }
  const resultType = checker.getNonNullableType(checker.getTypeAtLocation(call));
  const okType = getPropertyType(resultType, "ok", checker);
  return okType !== undefined && checker.typeToString(okType) !== "true";
}

function isReferenceTo(
  node: ts.Node,
  variable: ts.Identifier,
  checker: ts.TypeChecker,
): boolean {
  if (!ts.isIdentifier(node) || node === variable || node.text !== variable.text) {
    return false;
  }
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return symbol === checker.getSymbolAtLocation(variable);
}

function isUsed(variable: ts.Identifier, scope: ts.Node, checker: ts.TypeChecker): boolean {
  let used = false;
  forEachDescendant(scope, (node) => {
    used ||= isReferenceTo(node, variable, checker);
  });
  return used;
}

/** Whether the result is dropped, or kept in a variable that nothing reads. */
function isResultIgnored(
  call: ts.CallExpression,
  scope: ts.Node,
  checker: ts.TypeChecker,
): boolean {
  let outermost: ts.Expression = call;
  while (
    ts.isVoidExpression(outermost.parent) ||
    (ts.isExpression(outermost.parent) && unwrapExpression(outermost.parent) === call)
  ) {
    outermost = outermost.parent;
  }
  const { parent } = outermost;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return !isUsed(parent.name, scope, checker);
  }
  return ts.isExpressionStatement(parent);
}

/** A failed action leaves the aggregate unchanged, so saving it would lose the failure. */
export const actionResultRule: CheckRule = ({ sourceFiles, checker }) =>
  sourceFiles.flatMap((sourceFile) =>
    findDefinitions(sourceFile, ["command", "subscriber"]).flatMap(({ config }) => {
      const body = getFunctionProperty(config, "run")?.body;
      if (!body) {
        return [];
      }
      const ignoredCalls: ts.CallExpression[] = [];
      forEachDescendant(body, (node) => {
        if (
          ts.isCallExpression(node) &&
          isFallibleAction(node, checker) &&
          isResultIgnored(node, body, checker)
        ) {
          ignoredCalls.push(node);
        }
      });
      return ignoredCalls.map((call) =>
        createDiagnostic(
          sourceFile,
          call,
          RULE_NAME,
          `The result of ${call.expression.getText(sourceFile)}() is ignored, but the action can fail.`,
          "Keep the result and handle the failure before saving: if (!result.ok) return result. In a subscriber, return or throw.",
        ),
      );
    }),
  );

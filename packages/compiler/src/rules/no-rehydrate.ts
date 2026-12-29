import ts from "typescript";
import type { CheckRule } from "../program";
import { createDiagnostic, findTransactions, forEachDescendant } from "./ast-helpers";

const RULE_NAME = "no-rehydrate";
const REHYDRATE = "rehydrate";
const AGGREGATE_MEMBERS = [REHYDRATE, "create", "owns", "drainEvents"];

function isAggregateDefinition(node: ts.Node, checker: ts.TypeChecker): boolean {
  const type = checker.getTypeAtLocation(node);
  return AGGREGATE_MEMBERS.every((name) => checker.getPropertyOfType(type, name) !== undefined);
}

/** Whether the node reads `rehydrate` of an aggregate, also as `const { rehydrate } = Order`. */
function readsRehydrate(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === REHYDRATE && isAggregateDefinition(node.expression, checker);
  }
  if (ts.isElementAccessExpression(node)) {
    const key = node.argumentExpression;
    return (
      ts.isStringLiteralLike(key) &&
      key.text === REHYDRATE &&
      isAggregateDefinition(node.expression, checker)
    );
  }
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) {
    return false;
  }
  const key = node.propertyName ?? node.name;
  const source = node.parent.parent;
  return (
    ts.isIdentifier(key) &&
    key.text === REHYDRATE &&
    ts.isVariableDeclaration(source) &&
    source.initializer !== undefined &&
    isAggregateDefinition(source.initializer, checker)
  );
}

/** `rehydrate()` accepts any state, so a transaction could save a change that no action allows. */
export const noRehydrateRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) =>
    findTransactions(sourceFile, ctx).flatMap(({ body }) => {
      const uses: ts.Node[] = [];
      forEachDescendant(body, (node) => {
        if (readsRehydrate(node, ctx.checker)) {
          uses.push(node);
        }
      });
      return uses.map((node) =>
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          "rehydrate() skips the actions of the aggregate; only adapters and examples need it.",
          "Load the aggregate with get() of its repository, and change it with an action. Add an action if none fits.",
        ),
      );
    }),
  );

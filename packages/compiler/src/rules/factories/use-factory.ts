import ts from "typescript";
import type { CheckRule } from "../../program";
import { createDiagnostic, findTransactions, resolveSymbol } from "../ast-helpers";
import { findFactoryCalls, getFactoryObject } from "./factory-calls";

const RULE_NAME = "use-factory";

function getAggregateSymbol(
  property: ts.ObjectLiteralElementLike,
  checker: ts.TypeChecker,
): ts.Symbol | undefined {
  if (ts.isShorthandPropertyAssignment(property)) {
    return resolveSymbol(checker.getShorthandAssignmentValueSymbol(property), checker);
  }
  return ts.isPropertyAssignment(property)
    ? resolveSymbol(checker.getSymbolAtLocation(property.initializer), checker)
    : undefined;
}

function findFactoryByAggregate(
  sourceFiles: readonly ts.SourceFile[],
  checker: ts.TypeChecker,
): ReadonlyMap<ts.Symbol, string> {
  const factoryByAggregate = new Map<ts.Symbol, string>();
  for (const factoryCall of sourceFiles.flatMap(findFactoryCalls)) {
    for (const property of getFactoryObject(factoryCall, "creates")?.properties ?? []) {
      const aggregate = getAggregateSymbol(property, checker);
      if (aggregate) {
        factoryByAggregate.set(aggregate, factoryCall.name);
      }
    }
  }
  return factoryByAggregate;
}

/** `Order.create()` in a transaction would skip the rules and events of the factory for `Order`. */
export const useFactoryRule: CheckRule = ({ sourceFiles, checker }) => {
  const factoryByAggregate = findFactoryByAggregate(sourceFiles, checker);

  return sourceFiles.flatMap((sourceFile) =>
    findTransactions(sourceFile).flatMap(({ body }) => {
      return findCreateCalls(body).flatMap(({ call, aggregate }) => {
        const symbol = resolveSymbol(checker.getSymbolAtLocation(aggregate), checker);
        const factoryName = symbol && factoryByAggregate.get(symbol);
        if (!factoryName) {
          return [];
        }
        return [
          createDiagnostic(
            sourceFile,
            call,
            RULE_NAME,
            `${aggregate.text}.create() skips the rules of ${factoryName}.`,
            `Create it with a method of ${factoryName}, and add one if none fits.`,
          ),
        ];
      });
    }),
  );
};

interface CreateCall {
  readonly call: ts.CallExpression;
  readonly aggregate: ts.Identifier;
}

function findCreateCalls(body: ts.Node): CreateCall[] {
  const calls: CreateCall[] = [];
  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "create" &&
      ts.isIdentifier(node.expression.expression)
    ) {
      calls.push({ call: node, aggregate: node.expression.expression });
    }
    ts.forEachChild(node, visit);
  }
  visit(body);
  return calls;
}

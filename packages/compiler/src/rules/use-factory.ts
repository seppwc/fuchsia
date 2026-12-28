import ts from "typescript";
import type { CheckRule } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  forEachDescendant,
  getFunctionProperty,
  getPropertyByName,
  unwrapExpression,
} from "./ast-helpers";

const RULE_NAME = "use-factory";

interface FactoryDeclaration {
  readonly name: string;
  readonly creates: ts.ObjectLiteralExpression;
}

function toFactoryDeclaration(node: ts.Node): FactoryDeclaration | null {
  if (
    !ts.isCallExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== "factory"
  ) {
    return null;
  }
  const [name, config] = node.arguments;
  if (!name || !ts.isStringLiteralLike(name) || !config || !ts.isObjectLiteralExpression(config)) {
    return null;
  }
  const property = getPropertyByName(config, "creates");
  const creates =
    property && ts.isPropertyAssignment(property) ? unwrapExpression(property.initializer) : null;
  return creates && ts.isObjectLiteralExpression(creates) ? { name: name.text, creates } : null;
}

/** The declaration behind a symbol, also when it was imported. */
function resolveSymbol(
  symbol: ts.Symbol | undefined,
  checker: ts.TypeChecker,
): ts.Symbol | undefined {
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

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
  for (const sourceFile of sourceFiles) {
    forEachDescendant(sourceFile, (node) => {
      const declaration = toFactoryDeclaration(node);
      for (const property of declaration?.creates.properties ?? []) {
        const aggregate = getAggregateSymbol(property, checker);
        if (declaration && aggregate) {
          factoryByAggregate.set(aggregate, declaration.name);
        }
      }
    });
  }
  return factoryByAggregate;
}

/** `Order.create()` in `run()` would skip the rules and events of the factory for `Order`. */
export const useFactoryRule: CheckRule = ({ sourceFiles, checker }) => {
  const factoryByAggregate = findFactoryByAggregate(sourceFiles, checker);

  return sourceFiles.flatMap((sourceFile) =>
    findDefinitions(sourceFile, ["command", "subscriber"]).flatMap(({ config }) => {
      const body = getFunctionProperty(config, "run")?.body;
      if (!body) {
        return [];
      }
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

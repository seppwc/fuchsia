import ts from "typescript";
import { forEachDescendant, getPropertyByName, unwrapExpression } from "../ast-helpers";

export interface FactoryCall {
  readonly name: string;
  readonly config: ts.ObjectLiteralExpression;
}

function toFactoryCall(node: ts.Node): FactoryCall | null {
  if (
    !ts.isCallExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== "factory"
  ) {
    return null;
  }
  const [name, configArgument] = node.arguments;
  const config = configArgument && unwrapExpression(configArgument);
  if (!name || !ts.isStringLiteralLike(name) || !config || !ts.isObjectLiteralExpression(config)) {
    return null;
  }
  return { name: name.text, config };
}

/** Finds each `factory("<name>", { ... })` in a file. */
export function findFactoryCalls(sourceFile: ts.SourceFile): FactoryCall[] {
  const calls: FactoryCall[] = [];
  forEachDescendant(sourceFile, (node) => {
    const call = toFactoryCall(node);
    if (call) {
      calls.push(call);
    }
  });
  return calls;
}

/** The object literal in a property of the factory, such as `creates` or `methods`. */
export function getFactoryObject(
  { config }: FactoryCall,
  propertyName: "creates" | "methods",
): ts.ObjectLiteralExpression | null {
  const property = getPropertyByName(config, propertyName);
  if (!property || !ts.isPropertyAssignment(property)) {
    return null;
  }
  const initializer = unwrapExpression(property.initializer);
  return ts.isObjectLiteralExpression(initializer) ? initializer : null;
}

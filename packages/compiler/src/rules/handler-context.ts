import ts from "typescript";
import { unwrapExpression, type HandlerNode } from "./ast-helpers";

export interface HandlerScope {
  readonly handler: HandlerNode;
  readonly checker: ts.TypeChecker;
}

/** The declaration of a variable, unless it comes later, as in `const a = a`. */
function findEarlierDeclaration(
  identifier: ts.Identifier,
  { checker }: HandlerScope,
): ts.Declaration | undefined {
  const declaration = checker.getSymbolAtLocation(identifier)?.valueDeclaration;
  return declaration && declaration.end <= identifier.pos ? declaration : undefined;
}

/** Whether a pattern such as `{ actor }` takes its names from the context of the handler. */
function destructuresContext({ parent }: ts.BindingPattern, scope: HandlerScope): boolean {
  if (ts.isVariableDeclaration(parent)) {
    return parent.initializer !== undefined && isContext(parent.initializer, scope);
  }
  return parent === scope.handler.parameters[0];
}

function isContext(expression: ts.Expression, scope: HandlerScope): boolean {
  const target = unwrapExpression(expression);
  const declaration = ts.isIdentifier(target) ? findEarlierDeclaration(target, scope) : undefined;
  if (!declaration) {
    return false;
  }
  if (ts.isVariableDeclaration(declaration)) {
    return declaration.initializer !== undefined && isContext(declaration.initializer, scope);
  }
  if (ts.isBindingElement(declaration)) {
    return declaration.dotDotDotToken !== undefined && destructuresContext(declaration.parent, scope);
  }
  return declaration === scope.handler.parameters[0];
}

/** Whether `{ <member>: ... }` takes a member, such as `actor`, from the context of the handler. */
export function bindsContextMember(
  element: ts.BindingElement,
  member: string,
  scope: HandlerScope,
): boolean {
  const key = element.propertyName ?? element.name;
  return (
    !element.dotDotDotToken &&
    (ts.isIdentifier(key) || ts.isStringLiteral(key)) &&
    key.text === member &&
    destructuresContext(element.parent, scope)
  );
}

/** Whether an expression is a member of the first argument of the handler, under any name. */
export function isContextMember(
  expression: ts.Expression,
  member: string,
  scope: HandlerScope,
): boolean {
  const target = unwrapExpression(expression);
  if (ts.isPropertyAccessExpression(target)) {
    return target.name.text === member && isContext(target.expression, scope);
  }
  if (ts.isElementAccessExpression(target)) {
    const key = target.argumentExpression;
    return ts.isStringLiteralLike(key) && key.text === member && isContext(target.expression, scope);
  }
  const declaration = ts.isIdentifier(target) ? findEarlierDeclaration(target, scope) : undefined;
  if (!declaration) {
    return false;
  }
  if (ts.isBindingElement(declaration)) {
    return bindsContextMember(declaration, member, scope);
  }
  return (
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer !== undefined &&
    isContextMember(declaration.initializer, member, scope)
  );
}

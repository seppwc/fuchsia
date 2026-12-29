import ts from "typescript";
import type { RuleContext } from "../program";

export const NETWORK_GLOBALS = ["fetch", "WebSocket", "XMLHttpRequest", "EventSource"] as const;

/** Whether the identifier refers to a value rather than naming a property or a declaration. */
export function isGlobalReference(node: ts.Identifier, ctx: RuleContext): boolean {
  const { parent } = node;
  if (
    (ts.isPropertyAccessExpression(parent) &&
      parent.name === node &&
      parent.expression.getText() !== "globalThis") ||
    ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) &&
      parent.name === node)
  ) {
    return false;
  }
  const declarations =
    ctx.checker.getSymbolAtLocation(node)?.declarations ?? [];
  return !declarations.some((declaration) =>
    ctx.sourceFiles.includes(declaration.getSourceFile()),
  );
}

/** Names the use of a global, such as `fetch` or `process.env`. */
export function describeGlobalUse(node: ts.Identifier): string {
  const { parent } = node;
  const isObject = ts.isPropertyAccessExpression(parent) && parent.expression === node;
  return isObject ? parent.getText() : node.text;
}

import ts from "typescript";
import type { RuleContext } from "../program";
import { forEachDescendant, unwrapExpression } from "./ast-helpers";

export const NETWORK_GLOBALS = ["fetch", "WebSocket", "XMLHttpRequest", "EventSource"] as const;
/** The name of a use that hides which globals the code reaches, such as `const g = globalThis`. */
export const GLOBAL_OBJECT = "globalThis";
export const GLOBAL_OBJECT_FIX = "Use the global by its own name, such as structuredClone().";

const GLOBAL_OBJECT_NAMES = new Set([GLOBAL_OBJECT, "global"]);

export interface GlobalUse {
  readonly node: ts.Expression;
  /** The name of the global, also in `globalThis.fetch`. */
  readonly name: string;
  /** What the code reads from it, or `null` if it uses the global itself. */
  readonly members: readonly string[] | null;
}

/** Whether the identifier stands for a value, rather than naming a type, property, or declaration. */
function isValueReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isShorthandPropertyAssignment(parent)) {
    return true;
  }
  const isName =
    ("name" in parent && parent.name === node) ||
    ("propertyName" in parent && parent.propertyName === node);
  const isInTypeQuery = ts.isTypeQueryNode(parent) || ts.isQualifiedName(parent);
  return !isName && !isInTypeQuery && !ts.isPartOfTypeNode(node) && !ts.isPartOfTypeNode(parent);
}

function isGlobalReference(node: ts.Identifier, { checker, sourceFiles }: RuleContext): boolean {
  if (!isValueReference(node)) {
    return false;
  }
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return !(symbol?.declarations ?? []).some((declaration) =>
    sourceFiles.includes(declaration.getSourceFile()),
  );
}

function getAccessedName(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  return ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
    ? node.argumentExpression.text
    : null;
}

/** The global that an expression refers to: `fetch`, `globalThis.fetch`, or `globalThis["fetch"]`. */
function getGlobalName(node: ts.Node, ctx: RuleContext): string | null {
  if (ts.isIdentifier(node)) {
    return isGlobalReference(node, ctx) ? node.text : null;
  }
  const accessedName = getAccessedName(node);
  if (
    accessedName === null ||
    !(ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
  ) {
    return null;
  }
  const objectName = getGlobalName(unwrapExpression(node.expression), ctx);
  return objectName !== null && GLOBAL_OBJECT_NAMES.has(objectName) ? accessedName : null;
}

/** The expression with the parentheses and type assertions around it. */
export function getOutermostExpression(node: ts.Expression): ts.Expression {
  const { parent } = node;
  return ts.isExpression(parent) && unwrapExpression(parent) === unwrapExpression(node)
    ? getOutermostExpression(parent)
    : node;
}

function getDestructuredNames({ elements }: ts.ObjectBindingPattern): string[] | null {
  const names = elements.map(({ dotDotDotToken, propertyName, name }) => {
    const key = propertyName ?? name;
    return !dotDotDotToken && (ts.isIdentifier(key) || ts.isStringLiteral(key)) ? key.text : null;
  });
  return names.every((name) => name !== null) ? names : null;
}

function getMembers(node: ts.Expression): readonly string[] | null {
  const outermost = getOutermostExpression(node);
  const { parent } = outermost;
  if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
    return getDestructuredNames(parent.name);
  }
  const isObject =
    (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
    parent.expression === outermost;
  const accessedName = isObject ? getAccessedName(parent) : null;
  return accessedName === null ? null : [accessedName];
}

function toGlobalUses(node: ts.Node, ctx: RuleContext): GlobalUse[] {
  const name = getGlobalName(node, ctx);
  if (name === null) {
    return [];
  }
  const expression = node as ts.Expression;
  const members = getMembers(expression);
  if (!GLOBAL_OBJECT_NAMES.has(name)) {
    return [{ node: expression, name, members }];
  }
  if (members === null) {
    return [{ node: expression, name: GLOBAL_OBJECT, members }];
  }
  // `globalThis.fetch` is a use of its own, but `const { fetch } = globalThis` has no such node.
  return ts.isVariableDeclaration(getOutermostExpression(expression).parent)
    ? members.map((member) => ({ node: expression, name: member, members: null }))
    : [];
}

/** Finds each use of a global in a file, also through `globalThis`. */
export function findGlobalUses(sourceFile: ts.SourceFile, ctx: RuleContext): GlobalUse[] {
  const uses: GlobalUse[] = [];
  forEachDescendant(sourceFile, (node) => {
    uses.push(...toGlobalUses(node, ctx));
  });
  return uses;
}

/** Names the use of a global, such as `fetch` or `process.env`. */
export function describeGlobalUse({ name, members }: GlobalUse): string {
  return [name, ...(members ?? []).slice(0, 1)].join(".");
}

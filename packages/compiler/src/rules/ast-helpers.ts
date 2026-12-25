import ts from "typescript";
import type { Diagnostic, RuleContext } from "../program";

export type RunFunctionNode = ts.MethodDeclaration | ts.FunctionExpression | ts.ArrowFunction;

function positionOf(
  sourceFile: ts.SourceFile,
  node: ts.Node,
): { line: number; column: number } {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return { line: line + 1, column: character + 1 };
}

export function createDiagnostic(
  sourceFile: ts.SourceFile,
  node: ts.Node,
  rule: string,
  message: string,
  fix: string,
): Diagnostic {
  const { line, column } = positionOf(sourceFile, node);
  return {
    file: sourceFile.fileName,
    line,
    column,
    rule,
    message,
    fix,
  };
}

export function resolveImportTarget(
  specifier: string,
  fromFile: string,
  ctx: RuleContext,
): string | null {
  const resolved = ts.resolveModuleName(
    specifier,
    fromFile,
    ctx.compilerOptions,
    ts.sys,
  );
  const target = resolved.resolvedModule?.resolvedFileName;
  if (!target || resolved.resolvedModule?.isExternalLibraryImport) {
    return null;
  }
  return target;
}

export function unwrapExpression(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

export function findCallConfigObjects(
  sourceFile: ts.SourceFile,
  calleeNames: ReadonlySet<string>,
): Array<{ kind: string; config: ts.ObjectLiteralExpression }> {
  const results: Array<{ kind: string; config: ts.ObjectLiteralExpression }> = [];

  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      calleeNames.has(node.expression.text) &&
      node.arguments.length >= 1
    ) {
      const unwrapped = unwrapExpression(node.arguments[0]!);
      if (ts.isObjectLiteralExpression(unwrapped)) {
        results.push({ kind: node.expression.text, config: unwrapped });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return results;
}

export function findOperationConfigObjects(sourceFile: ts.SourceFile): ts.ObjectLiteralExpression[] {
  return findCallConfigObjects(sourceFile, new Set(["command", "query"])).map((r) => r.config);
}

export function getPropertyByName(
  obj: ts.ObjectLiteralExpression,
  name: string,
): ts.ObjectLiteralElementLike | undefined {
  return obj.properties.find(
    (prop) =>
      prop.name !== undefined &&
      (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
      prop.name.text === name,
  );
}

export function getFunctionProperty(
  obj: ts.ObjectLiteralExpression,
  name: string,
): RunFunctionNode | null {
  const prop = getPropertyByName(obj, name);
  if (!prop) {
    return null;
  }
  if (ts.isMethodDeclaration(prop)) {
    return prop;
  }
  if (
    ts.isPropertyAssignment(prop) &&
    (ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer))
  ) {
    return prop.initializer;
  }
  return null;
}

export function getRunFunction(obj: ts.ObjectLiteralExpression): RunFunctionNode | null {
  return getFunctionProperty(obj, "run");
}

export function getPropertyType(
  type: ts.Type,
  propertyName: string,
  checker: ts.TypeChecker,
): ts.Type | undefined {
  const property = checker.getPropertyOfType(type, propertyName);
  return property && checker.getTypeOfSymbol(property);
}

import type { ExprNode } from "fuchsiajs/internal";
import ts from "typescript";

function isStringLikeType(type: ts.Type): boolean {
  if ((type.flags & ts.TypeFlags.StringLike) !== 0) {
    return true;
  }
  if (type.isUnion()) {
    return type.types.length > 0 && type.types.every((member) => isStringLikeType(member));
  }
  return false;
}

function resolvePathType(
  segments: readonly string[],
  rawPath: string,
  dataType: ts.Type,
  loopScope: ReadonlyMap<string, ts.Type>,
  checker: ts.TypeChecker,
  reportUnknown: (message: string) => void,
): ts.Type | null {
  const firstSegment = segments[0]!;
  let current: ts.Type | undefined;

  if (loopScope.has(firstSegment)) {
    current = loopScope.get(firstSegment)!;
  } else {
    const nonNullableRoot = checker.getNonNullableType(dataType);
    if ((nonNullableRoot.flags & ts.TypeFlags.Any) !== 0) {
      return nonNullableRoot;
    }
    const rootProp = checker.getPropertyOfType(nonNullableRoot, firstSegment);
    if (!rootProp) {
      reportUnknown(
        `Unknown template expression "${rawPath}": property "${firstSegment}" does not exist on page data.`,
      );
      return null;
    }
    current = checker.getTypeOfSymbol(rootProp);
  }

  for (let i = 1; i < segments.length; i += 1) {
    const segment = segments[i]!;
    if (!current) {
      return null;
    }

    const nonNullable = checker.getNonNullableType(current);
    if ((nonNullable.flags & ts.TypeFlags.Any) !== 0) {
      return nonNullable;
    }

    if (
      segment === "length" &&
      (isStringLikeType(nonNullable) ||
        checker.isArrayType(nonNullable) ||
        checker.isTupleType(nonNullable))
    ) {
      current = checker.getNumberType();
      continue;
    }

    const prop = checker.getPropertyOfType(nonNullable, segment);
    if (!prop) {
      reportUnknown(
        `Unknown template expression "${rawPath}": property "${segment}" does not exist.`,
      );
      return null;
    }

    current = checker.getTypeOfSymbol(prop);
  }

  return current ?? null;
}

export function getArrayElementType(type: ts.Type, checker: ts.TypeChecker): ts.Type | null {
  const nonNullable = checker.getNonNullableType(type);
  if ((nonNullable.flags & ts.TypeFlags.Any) !== 0) {
    return nonNullable;
  }
  if (!checker.isArrayType(nonNullable) && !checker.isTupleType(nonNullable)) {
    return null;
  }
  return checker.getIndexTypeOfType(nonNullable, ts.IndexKind.Number) ?? null;
}

/** Reports unknown paths, and returns the type of `expr` when it is a path. */
export function validateExpressionType(
  expr: ExprNode,
  dataType: ts.Type,
  loopScope: ReadonlyMap<string, ts.Type>,
  checker: ts.TypeChecker,
  reportUnknown: (message: string) => void,
): ts.Type | null {
  switch (expr.kind) {
    case "literal":
      return null;
    case "path":
      return resolvePathType(
        expr.segments,
        expr.raw,
        dataType,
        loopScope,
        checker,
        reportUnknown,
      );
    case "unary":
      validateExpressionType(expr.operand, dataType, loopScope, checker, reportUnknown);
      return null;
    case "binary":
      validateExpressionType(expr.left, dataType, loopScope, checker, reportUnknown);
      validateExpressionType(expr.right, dataType, loopScope, checker, reportUnknown);
      return null;
  }
}

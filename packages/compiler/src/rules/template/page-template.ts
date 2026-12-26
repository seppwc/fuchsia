import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { getPropertyByName, getPropertyType, unwrapExpression } from "../ast-helpers";

export interface PageTemplateReference {
  readonly path: string;
  readonly node: ts.Node;
}

function resolveStringLiteralFromFile(
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
): string | null {
  const unwrapped = unwrapExpression(expr);
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return unwrapped.text;
  }

  if (ts.isIdentifier(unwrapped)) {
    for (const stmt of sourceFile.statements) {
      if (!ts.isVariableStatement(stmt)) {
        continue;
      }
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text === unwrapped.text &&
          decl.initializer
        ) {
          const init = unwrapExpression(decl.initializer);
          if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
            return init.text;
          }
        }
      }
    }
  }

  return null;
}

function isImportMetaUrl(node: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === "url" &&
    ts.isMetaProperty(node.expression) &&
    node.expression.keywordToken === ts.SyntaxKind.ImportKeyword
  );
}

function resolveTemplatePath(
  expr: ts.Expression,
  sourceFile: ts.SourceFile,
): string | null {
  const unwrapped = unwrapExpression(expr);
  if (!ts.isNewExpression(unwrapped)) {
    const literal = resolveStringLiteralFromFile(unwrapped, sourceFile);
    return literal === null ? null : resolve(dirname(sourceFile.fileName), literal);
  }

  const [relativeUrl, baseUrl] = unwrapped.arguments ?? [];
  if (
    !ts.isIdentifier(unwrapped.expression) ||
    unwrapped.expression.text !== "URL" ||
    !relativeUrl ||
    !baseUrl ||
    !isImportMetaUrl(baseUrl)
  ) {
    return null;
  }

  const literal = resolveStringLiteralFromFile(relativeUrl, sourceFile);
  if (literal === null) {
    return null;
  }
  const templateUrl = new URL(literal, pathToFileURL(sourceFile.fileName));
  return templateUrl.protocol === "file:" ? fileURLToPath(templateUrl) : null;
}

/** Returns `null` when the page has no template, or its path is not known statically. */
export function findPageTemplate(
  configObj: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
): PageTemplateReference | null {
  const templateProp = getPropertyByName(configObj, "template");
  if (!templateProp || !ts.isPropertyAssignment(templateProp)) {
    return null;
  }

  const node = templateProp.initializer;
  const path = resolveTemplatePath(node, sourceFile);
  return path === null ? null : { path, node };
}

/** The type that the `data` schema of a page parses to. */
export function extractPageDataType(
  configObj: ts.ObjectLiteralExpression,
  checker: ts.TypeChecker,
): ts.Type | null {
  const dataProp = getPropertyByName(configObj, "data");
  if (!dataProp) {
    return null;
  }

  let expr: ts.Node;
  if (ts.isPropertyAssignment(dataProp)) {
    expr = dataProp.initializer;
  } else if (ts.isShorthandPropertyAssignment(dataProp)) {
    expr = dataProp.name;
  } else {
    return null;
  }

  const schemaType = checker.getTypeAtLocation(expr);
  const parseType = getPropertyType(schemaType, "parse", checker);
  if (!parseType) {
    return null;
  }

  const signatures = parseType.getCallSignatures();
  if (signatures.length === 0) {
    return null;
  }

  const validationResultType = signatures[0]!.getReturnType();
  const candidates = validationResultType.isUnion()
    ? validationResultType.types
    : [validationResultType];

  for (const member of candidates) {
    const valueType = getPropertyType(member, "value", checker);
    if (valueType) {
      return valueType;
    }
  }

  return null;
}

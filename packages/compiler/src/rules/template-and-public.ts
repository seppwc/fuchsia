import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  parseTemplate,
  type ExprNode,
  type TemplateNode,
} from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findCallConfigObjects,
  getFunctionProperty,
  getPropertyByName,
  unwrapExpression,
} from "./ast-helpers";
import { checkRunBody } from "./thin-run";

const RULE_NAME = "template-and-public";

function extractPageDataType(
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
  const parseSymbol = schemaType.getProperty("parse");
  if (!parseSymbol) {
    return null;
  }

  const parseType = checker.getTypeOfPropertyOfType(schemaType, "parse");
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
    const valueProp = member.getProperty("value");
    if (valueProp) {
      return checker.getTypeOfPropertyOfType(member, "value") ?? null;
    }
  }

  return null;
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

function readPageTemplate(
  configObj: ts.ObjectLiteralExpression,
  sourceFile: ts.SourceFile,
  diagnostics: Diagnostic[],
): { source: string; node: ts.Node } | null {
  const templateProp = getPropertyByName(configObj, "template");
  if (!templateProp || !ts.isPropertyAssignment(templateProp)) {
    return null;
  }

  const node = templateProp.initializer;
  const templatePath = resolveTemplatePath(node, sourceFile);
  if (templatePath === null) {
    return null;
  }

  if (!existsSync(templatePath) || !statSync(templatePath).isFile()) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Template file "${templatePath}" does not exist.`,
        "Set template to the path of a template file, relative to the page file.",
      ),
    );
    return null;
  }

  return { source: readFileSync(templatePath, "utf8"), node };
}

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
    current = checker.getTypeOfPropertyOfType(nonNullableRoot, firstSegment);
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

    current = checker.getTypeOfPropertyOfType(nonNullable, segment);
  }

  return current ?? null;
}

function getArrayElementType(type: ts.Type, checker: ts.TypeChecker): ts.Type | null {
  const nonNullable = checker.getNonNullableType(type);
  if ((nonNullable.flags & ts.TypeFlags.Any) !== 0) {
    return nonNullable;
  }
  if (!checker.isArrayType(nonNullable) && !checker.isTupleType(nonNullable)) {
    return null;
  }
  return checker.getIndexTypeOfType(nonNullable, ts.IndexKind.Number) ?? null;
}

function validateExpressionType(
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

function checkPublicPathReference(
  rawUrl: string,
  hasInterpolation: boolean,
  ctx: RuleContext,
  sourceFile: ts.SourceFile,
  node: ts.Node,
  diagnostics: Diagnostic[],
): void {
  if (!rawUrl.includes("/public/")) {
    return;
  }

  if (hasInterpolation) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Dynamic /public/ path "${rawUrl}" is not allowed in templates.`,
        "Use a static /public/ file path without {{ ... }} interpolation.",
      ),
    );
    return;
  }

  const publicIndex = rawUrl.indexOf("/public/");
  const pathPart = rawUrl
    .slice(publicIndex + "/public/".length)
    .split(/[?#]/, 1)[0]!;

  if (pathPart.length === 0) {
    return;
  }

  const publicRoot = resolve(ctx.projectRoot, "public");
  const candidate = resolve(publicRoot, pathPart);
  const rel = relative(publicRoot, candidate);

  if (rel.startsWith("..") || !existsSync(candidate) || !statSync(candidate).isFile()) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Template references missing /public/ file "${rawUrl.slice(publicIndex)}".`,
        `Create the file at "public/${pathPart}" or update the template path.`,
      ),
    );
  }
}

function validateTemplateNodes(
  nodes: readonly TemplateNode[],
  dataType: ts.Type | null,
  loopScope: ReadonlyMap<string, ts.Type>,
  ctx: RuleContext,
  sourceFile: ts.SourceFile,
  templateNode: ts.Node,
  diagnostics: Diagnostic[],
): void {
  const reportUnknown = (message: string): void => {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        templateNode,
        RULE_NAME,
        message,
        "Ensure template expressions match fields defined in page.data.",
      ),
    );
  };

  for (const node of nodes) {
    if (node.kind === "doctype" || node.kind === "comment") {
      continue;
    }

    if (node.kind === "text") {
      if (dataType) {
        for (const part of node.parts) {
          if (part.kind === "interpolation") {
            validateExpressionType(
              part.expr,
              dataType,
              loopScope,
              ctx.checker,
              reportUnknown,
            );
          }
        }
      }
      continue;
    }

    let childScope = loopScope;
    if (node.forDirective && dataType) {
      const listType = validateExpressionType(
        node.forDirective.listExpr,
        dataType,
        loopScope,
        ctx.checker,
        reportUnknown,
      );
      if (listType) {
        const elementType = getArrayElementType(listType, ctx.checker);
        if (!elementType) {
          reportUnknown(
            `Template "for" loop expression must be an array type.`,
          );
        } else {
          const nextScope = new Map(loopScope);
          nextScope.set(node.forDirective.itemName, elementType);
          childScope = nextScope;
        }
      }
    }

    if (node.ifDirective && dataType) {
      validateExpressionType(
        node.ifDirective,
        dataType,
        childScope,
        ctx.checker,
        reportUnknown,
      );
    }

    for (const attr of node.attributes) {
      if (attr.rawValue !== null && attr.parts !== null) {
        const hasInterpolation = attr.parts.some((p) => p.kind === "interpolation");
        checkPublicPathReference(
          attr.rawValue,
          hasInterpolation,
          ctx,
          sourceFile,
          templateNode,
          diagnostics,
        );

        if (dataType) {
          for (const part of attr.parts) {
            if (part.kind === "interpolation") {
              validateExpressionType(
                part.expr,
                dataType,
                childScope,
                ctx.checker,
                reportUnknown,
              );
            }
          }
        }
      }
    }

    validateTemplateNodes(
      node.children,
      dataType,
      childScope,
      ctx,
      sourceFile,
      templateNode,
      diagnostics,
    );
  }
}

export const templateAndPublicRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    for (const { config } of findCallConfigObjects(sourceFile, new Set(["page"]))) {
      const loadNode = getFunctionProperty(config, "load");
      if (loadNode) {
        checkRunBody(sourceFile, loadNode, diagnostics);
      }

      const template = readPageTemplate(config, sourceFile, diagnostics);
      if (!template) {
        continue;
      }

      let ast: TemplateNode[];
      try {
        ast = parseTemplate(template.source);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            template.node,
            RULE_NAME,
            `Invalid HTML template: ${message}`,
            "Fix the template syntax or security error.",
          ),
        );
        continue;
      }

      const dataType = extractPageDataType(config, ctx.checker);
      validateTemplateNodes(
        ast,
        dataType,
        new Map(),
        ctx,
        sourceFile,
        template.node,
        diagnostics,
      );
    }
  }

  return diagnostics;
};

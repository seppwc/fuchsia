import {
  CSRF_FIELD,
  type PageRenderContext,
  type TemplateRenderer,
} from "../application/pages/page";
import { toLocalUrl } from "../url/local-url";
import { FORBIDDEN_PROPERTY_NAMES, isUnsafeUrl, URL_ATTRIBUTES } from "./template-security";
import { parseTemplate } from "./html-parser";
import { TemplateError } from "./template-error";
import type { ExprNode, TemplateNode, TextPart } from "./template-ast";

export { TemplateError };
export type { TemplateRenderer };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInterpolatedValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return escapeHtml(String(value));
}

function resolvePath(
  segments: readonly string[],
  scope: Readonly<Record<string, unknown>>,
): unknown {
  let current: unknown = scope;
  for (const segment of segments) {
    if (FORBIDDEN_PROPERTY_NAMES.has(segment)) {
      throw new TemplateError(`Forbidden property access "${segment}" in template expression.`);
    }
    if (
      current === null ||
      current === undefined ||
      (typeof current !== "object" && typeof current !== "string")
    ) {
      return undefined;
    }
    if (typeof current === "string" && segment === "length") {
      current = current.length;
      continue;
    }
    if (typeof current === "object" && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = (current as Record<string, unknown>)[segment];
      continue;
    }
    return undefined;
  }
  return current;
}

function evaluateExpression(expr: ExprNode, scope: Readonly<Record<string, unknown>>): unknown {
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "path":
      return resolvePath(expr.segments, scope);
    case "unary":
      return !evaluateExpression(expr.operand, scope);
    case "binary": {
      if (expr.operator === "&&") {
        const left = evaluateExpression(expr.left, scope);
        return left ? evaluateExpression(expr.right, scope) : left;
      }
      if (expr.operator === "||") {
        const left = evaluateExpression(expr.left, scope);
        return left ? left : evaluateExpression(expr.right, scope);
      }
      const left = evaluateExpression(expr.left, scope);
      const right = evaluateExpression(expr.right, scope);
      switch (expr.operator) {
        case "==":
           
          return left == right;
        case "!=":
           
          return left != right;
        case "===":
          return left === right;
        case "!==":
          return left !== right;
        case "<":
          return (left as number) < (right as number);
        case "<=":
          return (left as number) <= (right as number);
        case ">":
          return (left as number) > (right as number);
        case ">=":
          return (left as number) >= (right as number);
      }
    }
  }
}

function renderTextParts(
  parts: readonly TextPart[],
  scope: Readonly<Record<string, unknown>>,
): string {
  let out = "";
  for (const part of parts) {
    if (part.kind === "literal") {
      out += part.value;
    } else {
      out += formatInterpolatedValue(evaluateExpression(part.expr, scope));
    }
  }
  return out;
}

/** Only for a form that posts to this site, because another one must not get the token. */
function renderCsrfField(
  formAttributes: ReadonlyMap<string, string>,
  { csrfToken }: PageRenderContext,
): string {
  const isPost = formAttributes.get("method")?.trim().toLowerCase() === "post";
  const isLocal = toLocalUrl(formAttributes.get("action") ?? "") !== null;
  return csrfToken !== null && isPost && isLocal
    ? `<input type="hidden" name="${CSRF_FIELD}" value="${escapeHtml(csrfToken)}">`
    : "";
}

function renderElementInstance(
  node: Extract<TemplateNode, { kind: "element" }>,
  scope: Readonly<Record<string, unknown>>,
  context: PageRenderContext,
): string {
  if (node.ifDirective && !evaluateExpression(node.ifDirective, scope)) {
    return "";
  }

  let attrs = "";
  const attributeValues = new Map<string, string>();
  for (const attr of node.attributes) {
    if (attr.parts === null) {
      attrs += ` ${attr.name}`;
      continue;
    }
    const renderedValue = renderTextParts(attr.parts, scope);
    if (URL_ATTRIBUTES.has(attr.name.toLowerCase()) && isUnsafeUrl(renderedValue)) {
      throw new TemplateError(
        `Unsafe URL scheme in "${attr.name}" is not allowed: "${renderedValue}".`,
      );
    }
    attributeValues.set(attr.name.toLowerCase(), renderedValue);
    const quote = attr.quote || '"';
    attrs += ` ${attr.name}=${quote}${renderedValue}${quote}`;
  }

  if (node.voidElement) {
    return `<${node.tag}${attrs}>`;
  }
  if (node.selfClosing) {
    return `<${node.tag}${attrs} />`;
  }

  const childrenHtml = renderNodes(node.children, scope, context);
  const csrfField =
    node.tag.toLowerCase() === "form" ? renderCsrfField(attributeValues, context) : "";
  return `<${node.tag}${attrs}>${csrfField}${childrenHtml}</${node.tag}>`;
}

function renderNodes(
  nodes: readonly TemplateNode[],
  scope: Readonly<Record<string, unknown>>,
  context: PageRenderContext,
): string {
  let out = "";
  for (const node of nodes) {
    switch (node.kind) {
      case "doctype":
      case "comment":
        out += node.raw;
        break;
      case "text":
        out += renderTextParts(node.parts, scope);
        break;
      case "element": {
        if (node.forDirective) {
          const listValue = evaluateExpression(node.forDirective.listExpr, scope);
          if (listValue === null || listValue === undefined) {
            break;
          }
          if (!Array.isArray(listValue)) {
            throw new TemplateError(
              `Expected array for "for" loop, received ${typeof listValue}.`,
            );
          }
          for (const item of listValue) {
            const loopScope: Record<string, unknown> = {
              ...scope,
              [node.forDirective.itemName]: item,
            };
            out += renderElementInstance(node, loopScope, context);
          }
          break;
        }
        out += renderElementInstance(node, scope, context);
        break;
      }
    }
  }
  return out;
}

export class HtmlTemplateRenderer implements TemplateRenderer {
  render(
    template: string,
    data: unknown,
    context: PageRenderContext = { csrfToken: null },
  ): string {
    const ast = parseTemplate(template);
    const scope: Record<string, unknown> =
      typeof data === "object" && data !== null ? { ...(data as Record<string, unknown>) } : {};
    return renderNodes(ast, scope, context);
  }
}

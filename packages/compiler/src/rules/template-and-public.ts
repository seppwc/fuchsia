import { existsSync, readFileSync, statSync } from "node:fs";
import { parseTemplate, type TemplateNode } from "fuchsiajs";
import type ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import { createDiagnostic, findDefinitions } from "./ast-helpers";
import { getArrayElementType, validateExpressionType } from "./template/expression-types";
import { extractPageDataType, findPageTemplate } from "./template/page-template";
import { findPublicReferenceProblem } from "./template/public-reference";

const RULE_NAME = "template-and-public";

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
        const problem = findPublicReferenceProblem(
          attr.rawValue,
          hasInterpolation,
          ctx.projectRoot,
        );
        if (problem) {
          diagnostics.push(
            createDiagnostic(sourceFile, templateNode, RULE_NAME, problem.message, problem.fix),
          );
        }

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
    for (const { config } of findDefinitions(sourceFile, ["page"])) {
      const template = findPageTemplate(config, sourceFile);
      if (!template) {
        continue;
      }
      if (!existsSync(template.path) || !statSync(template.path).isFile()) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            template.node,
            RULE_NAME,
            `Template file "${template.path}" does not exist.`,
            "Set template to the path of a template file, relative to the page file.",
          ),
        );
        continue;
      }

      const templateSource = readFileSync(template.path, "utf8");
      let ast: TemplateNode[];
      try {
        ast = parseTemplate(templateSource);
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

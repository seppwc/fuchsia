import { relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import {
  DEFINITION_FUNCTIONS,
  type CodeFinder,
  type FoundCode,
  type FoundDefinition,
  type RuleContext,
} from "fuchsiajs/rules";
import ts from "typescript";
import {
  findModuleReferences,
  forEachDescendant,
  getFrameworkFunctionName,
  getPropertyByName,
  unwrapExpression,
} from "../rules/ast-helpers";
import { findGlobalUses } from "../rules/global-references";

function readOption(config: ts.ObjectLiteralExpression | undefined, name: string): ts.Node | null {
  const property = config && getPropertyByName(config, name);
  if (!property) {
    return null;
  }
  return ts.isPropertyAssignment(property) ? unwrapExpression(property.initializer) : property;
}

function findConstantName(call: ts.CallExpression): string | null {
  let expression: ts.Node = call;
  while (ts.isExpression(expression.parent) && unwrapExpression(expression.parent) === call) {
    expression = expression.parent;
  }
  const { parent } = expression;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : null;
}

export function createCodeFinder(ctx: RuleContext): CodeFinder {
  function locate(sourceFile: ts.SourceFile, node: ts.Node): FoundCode {
    return {
      node,
      path: relative(ctx.projectRoot, sourceFile.fileName).split(sep).join("/"),
      context: ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot)?.context ?? null,
    };
  }

  function toDefinition(sourceFile: ts.SourceFile, node: ts.Node): FoundDefinition | null {
    if (!ts.isCallExpression(node)) {
      return null;
    }
    const functionName = getFrameworkFunctionName(node.expression, ctx);
    const kind = DEFINITION_FUNCTIONS.find((known) => known === functionName);
    if (kind === undefined) {
      return null;
    }
    const config = node.arguments.map(unwrapExpression).find(ts.isObjectLiteralExpression);
    return {
      ...locate(sourceFile, node),
      kind,
      name: findConstantName(node),
      option: (name) => readOption(config, name),
    };
  }

  return {
    findDefinitions: (...kinds) =>
      ctx.sourceFiles.flatMap((sourceFile) => {
        const definitions: FoundDefinition[] = [];
        forEachDescendant(sourceFile, (node) => {
          const definition = toDefinition(sourceFile, node);
          if (definition && (kinds.length === 0 || kinds.includes(definition.kind))) {
            definitions.push(definition);
          }
        });
        return definitions;
      }),
    findImports: (wanted) =>
      ctx.sourceFiles.flatMap((sourceFile) =>
        findModuleReferences(sourceFile).flatMap(({ node, specifier }) => {
          const isWanted =
            wanted === undefined || specifier === wanted || specifier?.startsWith(`${wanted}/`);
          return specifier !== null && isWanted ? [{ ...locate(sourceFile, node), specifier }] : [];
        }),
      ),
    findGlobals: (...names) =>
      ctx.sourceFiles.flatMap((sourceFile) =>
        findGlobalUses(sourceFile, ctx)
          .filter(({ name }) => names.includes(name))
          .map(({ node, name, members }) => ({
            ...locate(sourceFile, node),
            name,
            members: members ?? [],
          })),
      ),
  };
}

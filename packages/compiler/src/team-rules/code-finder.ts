import { relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { RuleContext } from "../program";
import {
  findModuleReferences,
  forEachDescendant,
  getFrameworkFunctionName,
  getPropertyByName,
  unwrapExpression,
} from "../rules/ast-helpers";
import { findGlobalUses } from "../rules/global-references";

const DEFINITION_FUNCTIONS = [
  "adapter",
  "aggregate",
  "command",
  "contract",
  "entity",
  "event",
  "factory",
  "guard",
  "page",
  "query",
  "readPort",
  "repository",
  "saga",
  "step",
  "strategy",
  "subscriber",
  "value",
  "writePort",
] as const;

/** A function of `fuchsiajs` that defines something. */
export type DefinitionFunction = (typeof DEFINITION_FUNCTIONS)[number];

/** A place in the code of the project. */
export interface FoundCode {
  /** What to pass to `report()`. */
  readonly node: ts.Node;
  /** Relative to the project, with `/`, such as `src/contexts/ordering/events.ts`. */
  readonly path: string;
  /** The context that the file is in, or `null` outside of `src/contexts/`. */
  readonly context: string | null;
}

export interface FoundDefinition extends FoundCode {
  readonly kind: DefinitionFunction;
  /** The constant that it is assigned to, or `null` without one. */
  readonly name: string | null;
  /** The value of an option, such as `access`, or `null` if it is not written there. */
  option(name: string): ts.Node | null;
}

export interface FoundImport extends FoundCode {
  /** What is imported, as it is written. */
  readonly specifier: string;
}

export interface FoundGlobal extends FoundCode {
  /** The name of the global, such as `process`. */
  readonly name: string;
  /** What the code reads from it, such as `["env"]`. Empty if it uses the global itself. */
  readonly members: readonly string[];
}

/** Finds code by what it means, so that a rule does not have to walk the syntax tree. */
export interface CodeFinder {
  /** Finds calls such as `command()`, also under another name. Without `kinds`, finds all. */
  findDefinitions(...kinds: readonly DefinitionFunction[]): readonly FoundDefinition[];
  /** Finds imports of a package and its subpaths, or of one exact path. Without it, finds all. */
  findImports(specifier?: string): readonly FoundImport[];
  /** Finds uses of globals, such as `console`, also through `globalThis`. */
  findGlobals(...names: readonly string[]): readonly FoundGlobal[];
}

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

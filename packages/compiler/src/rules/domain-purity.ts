import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  forEachDescendant,
  isProjectFile,
  resolveImportTarget,
  type ModuleReference,
} from "./ast-helpers";

const RULE_NAME = "no-domain-io";
const FRAMEWORK_MODULE = "fuchsiajs";
const DOMAIN_PRIMITIVES = new Set(["t", "value", "event", "aggregate"]);

const TIME_FIX =
  "Pass the current time as a parameter from the operation or a clock port.";
const RANDOMNESS_FIX = "Pass generated IDs or random values in from a port.";
const IO_FIX =
  "Move I/O behind a port in ports/ and implement it in adapters/.";
const CONFIGURATION_FIX =
  "Pass configuration values into the domain as parameters.";

const IMPURE_GLOBALS: ReadonlyMap<string, string> = new Map([
  ["fetch", IO_FIX],
  ["WebSocket", IO_FIX],
  ["XMLHttpRequest", IO_FIX],
  ["EventSource", IO_FIX],
  ["setTimeout", IO_FIX],
  ["setInterval", IO_FIX],
  ["setImmediate", IO_FIX],
  ["crypto", RANDOMNESS_FIX],
  ["performance", TIME_FIX],
  ["process", CONFIGURATION_FIX],
]);

const IMPURE_MEMBERS: ReadonlyMap<string, string> = new Map([
  ["Date.now", TIME_FIX],
  ["Math.random", RANDOMNESS_FIX],
]);

interface Impurity {
  readonly name: string;
  readonly fix: string;
}

/** Whether the identifier refers to a value rather than naming a property or a declaration. */
function isGlobalReference(node: ts.Identifier, ctx: RuleContext): boolean {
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

function findImpurity(node: ts.Node, ctx: RuleContext): Impurity | null {
  const readsCurrentTime =
    (ts.isNewExpression(node) && !node.arguments?.length) ||
    ts.isCallExpression(node);
  if (
    readsCurrentTime &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "Date"
  ) {
    return {
      name: ts.isNewExpression(node) ? "new Date()" : "Date()",
      fix: TIME_FIX,
    };
  }

  if (ts.isPropertyAccessExpression(node)) {
    const name = node.getText().replace(/^globalThis\./, "");
    const fix = IMPURE_MEMBERS.get(name);
    return fix === undefined ? null : { name, fix };
  }

  if (!ts.isIdentifier(node)) {
    return null;
  }
  const fix = IMPURE_GLOBALS.get(node.text);
  if (fix === undefined || !isGlobalReference(node, ctx)) {
    return null;
  }
  const isObject =
    ts.isPropertyAccessExpression(node.parent) &&
    node.parent.expression === node;
  return { name: isObject ? node.parent.getText() : node.text, fix };
}

function findForbiddenFrameworkImports(node: ts.Node): string[] {
  if (ts.isImportTypeNode(node)) {
    return [];
  }
  if (!ts.isImportDeclaration(node)) {
    return ["*"];
  }
  if (!node.importClause || node.importClause.isTypeOnly) {
    return [];
  }
  const bindings = node.importClause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) {
    return ["*"];
  }
  return bindings.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName ?? element.name).text)
    .filter((name) => !DOMAIN_PRIMITIVES.has(name));
}

function checkImport(
  sourceFile: ts.SourceFile,
  { node, specifier }: ModuleReference,
  ctx: RuleContext,
): Diagnostic[] {
  if (specifier === null) {
    return [];
  }

  if (specifier === FRAMEWORK_MODULE) {
    return findForbiddenFrameworkImports(node)
      .filter((name) => !isTypeExport(node, name, ctx))
      .map((name) =>
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `Domain modules must not import "${name}" from "${FRAMEWORK_MODULE}".`,
          `Import only ${[...DOMAIN_PRIMITIVES].join(", ")}, and types.`,
        ),
      );
  }

  const target = resolveImportTarget(specifier, sourceFile.fileName, ctx);
  const isOwnedByBoundaryRule =
    specifier.startsWith(".") ||
    (target !== null && isProjectFile(target, ctx));
  return isOwnedByBoundaryRule
    ? []
    : [
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `Domain modules must not import "${specifier}".`,
          `Domain modules may import only "${FRAMEWORK_MODULE}" and their own domain. ${IO_FIX}`,
        ),
      ];
}

/** `import { Id }` without `type` is fine when `Id` is only a type. */
function isTypeExport(node: ts.Node, name: string, ctx: RuleContext): boolean {
  if (!ts.isImportDeclaration(node)) {
    return false;
  }
  const moduleSymbol = ctx.checker.getSymbolAtLocation(node.moduleSpecifier);
  const exported =
    moduleSymbol &&
    ctx.checker
      .getExportsOfModule(moduleSymbol)
      .find((symbol) => symbol.name === name);
  if (!exported) {
    return false;
  }
  const isAlias = (exported.flags & ts.SymbolFlags.Alias) !== 0;
  const symbol = isAlias ? ctx.checker.getAliasedSymbol(exported) : exported;
  return (symbol.flags & ts.SymbolFlags.Value) === 0;
}

/** Keeps `domain/` free of I/O, clocks, randomness, and outside dependencies. */
export const domainPurityRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const location = ContextLayout.parseLocation(
      sourceFile.fileName,
      ctx.projectRoot,
    );
    if (location?.layer !== "domain") {
      continue;
    }

    for (const reference of findModuleReferences(sourceFile)) {
      diagnostics.push(...checkImport(sourceFile, reference, ctx));
    }
    forEachDescendant(sourceFile, (node) => {
      const impurity = findImpurity(node, ctx);
      if (impurity) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            RULE_NAME,
            `Domain modules must not use ${impurity.name}.`,
            impurity.fix,
          ),
        );
      }
    });
  }

  return diagnostics;
};

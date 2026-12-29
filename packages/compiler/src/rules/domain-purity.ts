import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  forEachDescendant,
  FRAMEWORK_MODULE,
  isOwnProjectReference,
  type ModuleReference,
} from "./ast-helpers";

const RULE_NAME = "no-domain-io";

const TIME_FIX =
  "Pass the current time as a parameter from the operation or a clock port.";
const RANDOMNESS_FIX = "Pass generated IDs or random values in from a port.";
const IO_FIX =
  "Move I/O behind a port in ports/ and implement it in adapters/.";
const PACKAGE_FIX =
  "For a small helper, use plain JavaScript or write a function. For anything else, use the package in an adapter, behind a port, and pass in the result.";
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

/** The code that must be pure, and what it may import. */
interface PureCode {
  readonly name: string;
  readonly primitives: ReadonlySet<string>;
  readonly ownFiles: string;
}

const DOMAIN: PureCode = {
  name: "Domain",
  primitives: new Set(["t", "value", "event", "aggregate", "factory", "strategy", "entity"]),
  ownFiles: "files in their own domain/ or in src/shared/",
};
/** Domain concepts, such as value objects and aggregates, belong to one context. */
const SHARED: PureCode = {
  name: "Shared",
  primitives: new Set(["t"]),
  ownFiles: "other files in src/shared/",
};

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

function findForbiddenFrameworkImports(
  node: ts.Node,
  primitives: ReadonlySet<string>,
): string[] {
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
    .filter((name) => !primitives.has(name));
}

function checkImport(
  sourceFile: ts.SourceFile,
  { node, specifier }: ModuleReference,
  { name: codeName, primitives, ownFiles }: PureCode,
  ctx: RuleContext,
): Diagnostic[] {
  if (specifier === null) {
    return [];
  }

  if (specifier === FRAMEWORK_MODULE) {
    return findForbiddenFrameworkImports(node, primitives)
      .filter((name) => !isTypeExport(node, name, ctx))
      .map((name) =>
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `${codeName} modules must not import "${name}" from "${FRAMEWORK_MODULE}".`,
          `Import only ${[...primitives].join(", ")}, and types.`,
        ),
      );
  }

  return isOwnProjectReference(specifier, sourceFile, ctx)
    ? []
    : [
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `${codeName} modules must not import "${specifier}".`,
          `${codeName} modules may import only "${FRAMEWORK_MODULE}" and ${ownFiles}. ${PACKAGE_FIX}`,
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

function findPureCode({ fileName }: ts.SourceFile, { projectRoot }: RuleContext): PureCode | null {
  if (ContextLayout.isSharedFile(fileName, projectRoot)) {
    return SHARED;
  }
  return ContextLayout.parseLocation(fileName, projectRoot)?.layer === "domain" ? DOMAIN : null;
}

/** Keeps `domain/` and `src/shared/` free of I/O, clocks, randomness, and outside dependencies. */
export const domainPurityRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const pureCode = findPureCode(sourceFile, ctx);
    if (!pureCode) {
      continue;
    }

    for (const reference of findModuleReferences(sourceFile)) {
      diagnostics.push(...checkImport(sourceFile, reference, pureCode, ctx));
    }
    forEachDescendant(sourceFile, (node) => {
      const impurity = findImpurity(node, ctx);
      if (impurity) {
        diagnostics.push(
          createDiagnostic(
            sourceFile,
            node,
            RULE_NAME,
            `${pureCode.name} modules must not use ${impurity.name}.`,
            impurity.fix,
          ),
        );
      }
    });
  }

  return diagnostics;
};

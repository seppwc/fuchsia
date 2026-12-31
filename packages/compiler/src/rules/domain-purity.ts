import { ContextLayout, type ContextLayer } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  FRAMEWORK_MODULE,
  isOwnProjectReference,
  type ModuleReference,
} from "./ast-helpers";
import {
  describeGlobalUse,
  findGlobalUses,
  getOutermostExpression,
  GLOBAL_OBJECT,
  GLOBAL_OBJECT_FIX,
  NETWORK_GLOBALS,
  type GlobalUse,
} from "./global-references";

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
  ...NETWORK_GLOBALS.map((name) => [name, IO_FIX] as const),
  ["setTimeout", IO_FIX],
  ["setInterval", IO_FIX],
  ["setImmediate", IO_FIX],
  ["crypto", RANDOMNESS_FIX],
  ["performance", TIME_FIX],
  ["process", CONFIGURATION_FIX],
  [GLOBAL_OBJECT, GLOBAL_OBJECT_FIX],
]);

/** Globals that are pure except for one member. */
const IMPURE_MEMBERS: ReadonlyMap<string, { readonly member: string; readonly fix: string }> =
  new Map([
    ["Date", { member: "now", fix: TIME_FIX }],
    ["Math", { member: "random", fix: RANDOMNESS_FIX }],
  ]);

/** The code that must be pure, and what it may import. */
interface PureCode {
  readonly name: string;
  readonly primitives: ReadonlySet<string>;
  readonly ownFiles: string;
}

const DOMAIN: PureCode = {
  name: "Domain modules",
  primitives: new Set(["t", "value", "event", "aggregate", "factory", "strategy", "entity"]),
  ownFiles: "files in their own domain/ or in src/shared/",
};
/** Domain concepts, such as value objects and aggregates, belong to one context. */
const SHARED: PureCode = {
  name: "Shared modules",
  primitives: new Set(["t"]),
  ownFiles: "other files in src/shared/",
};

const PURE_LAYERS: Readonly<Partial<Record<ContextLayer, PureCode>>> = {
  domain: DOMAIN,
  // Other contexts import both, so they must not lead to anything else in the context.
  schemas: { name: "schemas.ts", primitives: new Set(["t"]), ownFiles: "files in src/shared/" },
  index: {
    name: "index.ts",
    primitives: new Set(["contract"]),
    ownFiles: "schemas.ts and events.ts of its context",
  },
};

export interface Impurity {
  readonly name: string;
  readonly fix: string;
}

/** Whether the global is on the right of `instanceof`, which only compares it. */
function isInstanceCheck(node: ts.Expression): boolean {
  const { parent } = node;
  return (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
    parent.right === node
  );
}

function findDateImpurity(node: ts.Expression): Impurity | null {
  const { parent } = node;
  if (ts.isNewExpression(parent) && parent.expression === node) {
    return parent.arguments?.length ? null : { name: "new Date()", fix: TIME_FIX };
  }
  return ts.isCallExpression(parent) && parent.expression === node
    ? { name: "Date()", fix: TIME_FIX }
    : { name: "Date as a value", fix: "Call it where you need it, such as new Date(timestamp)." };
}

function findImpurity(use: GlobalUse): Impurity | null {
  const { name, members } = use;
  const fix = IMPURE_GLOBALS.get(name);
  if (fix !== undefined) {
    return { name: describeGlobalUse(use), fix };
  }
  const impure = IMPURE_MEMBERS.get(name);
  if (!impure) {
    return null;
  }
  if (members !== null) {
    return members.includes(impure.member)
      ? { name: `${name}.${impure.member}`, fix: impure.fix }
      : null;
  }
  const node = getOutermostExpression(use.node);
  if (isInstanceCheck(node)) {
    return null;
  }
  return name === "Date"
    ? findDateImpurity(node)
    : { name: `${name} as a value`, fix: `Use its members by name, such as ${name}.max().` };
}

/** Finds I/O, clocks, randomness, and settings that a file gets from globals. */
export function findImpurities(
  sourceFile: ts.SourceFile,
  ctx: RuleContext,
): (Impurity & { readonly node: ts.Node })[] {
  return findGlobalUses(sourceFile, ctx).flatMap((use) => {
    const impurity = findImpurity(use);
    return impurity ? [{ ...impurity, node: use.node }] : [];
  });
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
          `${codeName} must not import "${name}" from "${FRAMEWORK_MODULE}".`,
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
          `${codeName} must not import "${specifier}".`,
          `${codeName} may import only "${FRAMEWORK_MODULE}" and ${ownFiles}. ${PACKAGE_FIX}`,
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
  const layer = ContextLayout.parseLocation(fileName, projectRoot)?.layer;
  return (layer && PURE_LAYERS[layer]) ?? null;
}

/** Keeps `domain/`, `src/shared/`, and what a context offers to others free of I/O, clocks, randomness, and outside dependencies. */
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
    for (const { node, name, fix } of findImpurities(sourceFile, ctx)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          RULE_NAME,
          `${pureCode.name} must not use ${name}.`,
          fix,
        ),
      );
    }
  }

  return diagnostics;
};

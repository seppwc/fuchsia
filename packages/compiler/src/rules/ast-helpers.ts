import { isAbsolute, relative } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import ts from "typescript";
import type { Diagnostic, RuleContext } from "../program";

export const FRAMEWORK_MODULE = "fuchsiajs";

export type HandlerNode = ts.MethodDeclaration | ts.FunctionExpression | ts.ArrowFunction;

type DiagnosticRange = Required<Pick<Diagnostic, "line" | "column" | "endLine" | "endColumn">>;

/** Converts positions in the text to lines and columns, which start at 1. */
export function toDiagnosticRange(
  sourceFile: ts.SourceFile,
  start: number,
  end: number,
): DiagnosticRange {
  const first = sourceFile.getLineAndCharacterOfPosition(start);
  const last = sourceFile.getLineAndCharacterOfPosition(end);
  return {
    line: first.line + 1,
    column: first.character + 1,
    endLine: last.line + 1,
    endColumn: last.character + 1,
  };
}

export function createDiagnostic(
  sourceFile: ts.SourceFile,
  node: ts.Node,
  rule: string,
  message: string,
  fix: string,
): Diagnostic {
  const range = toDiagnosticRange(sourceFile, node.getStart(sourceFile), node.getEnd());
  // A problem with a whole file is reported at its start.
  const { line, column } = range;
  return {
    file: sourceFile.fileName,
    ...(ts.isSourceFile(node) ? { line, column } : range),
    rule,
    message,
    fix,
  };
}

export function isProjectFile(filePath: string, ctx: RuleContext): boolean {
  const relativePath = relative(ctx.projectRoot, filePath);
  return !relativePath.startsWith("..") && !isAbsolute(relativePath);
}

export function resolveImportTarget(
  specifier: string,
  fromFile: string,
  ctx: RuleContext,
): string | null {
  const resolved = ts.resolveModuleName(
    specifier,
    fromFile,
    ctx.compilerOptions,
    ts.sys,
  );
  const target = resolved.resolvedModule?.resolvedFileName;
  if (!target || resolved.resolvedModule?.isExternalLibraryImport) {
    return null;
  }
  return target;
}

/** Whether an import stays in the project. The boundary rule checks those that do. */
export function isOwnProjectReference(
  specifier: string,
  sourceFile: ts.SourceFile,
  ctx: RuleContext,
): boolean {
  const isProjectPath = specifier.startsWith(".") || ImportAliases.toSourcePath(specifier) !== null;
  if (isProjectPath && !specifier.includes("/node_modules/")) {
    return true;
  }
  const target = resolveImportTarget(specifier, sourceFile.fileName, ctx);
  return target !== null && isProjectFile(target, ctx);
}

export function unwrapExpression(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

const functionNamesByProgram = new WeakMap<ts.Program, ReadonlyMap<ts.Symbol, string>>();

function collectFunctionNames({ sourceFiles, checker }: RuleContext): ReadonlyMap<ts.Symbol, string> {
  const names = new Map<ts.Symbol, string>();
  const frameworkModules = new Set<ts.Symbol>();
  for (const statement of sourceFiles.flatMap((sourceFile) => [...sourceFile.statements])) {
    const specifier =
      ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
        ? statement.moduleSpecifier
        : undefined;
    if (specifier && ts.isStringLiteral(specifier) && specifier.text === FRAMEWORK_MODULE) {
      const moduleSymbol = checker.getSymbolAtLocation(specifier);
      if (moduleSymbol) {
        frameworkModules.add(moduleSymbol);
      }
    }
  }
  for (const exported of [...frameworkModules].flatMap((module) => checker.getExportsOfModule(module))) {
    const symbol = resolveSymbol(exported, checker);
    if (symbol && symbol.flags & ts.SymbolFlags.Function) {
      names.set(symbol, exported.name);
    }
  }
  return names;
}

function getFunctionNames(ctx: RuleContext): ReadonlyMap<ts.Symbol, string> {
  const known = functionNamesByProgram.get(ctx.program);
  if (known) {
    return known;
  }
  const names = collectFunctionNames(ctx);
  functionNamesByProgram.set(ctx.program, names);
  return names;
}

/**
 * The name in `fuchsiajs` of the function that an expression has the type of, whatever the file
 * calls it. A function of the project that is only named `query` has none.
 */
export function getFrameworkFunctionName(
  expression: ts.Expression,
  ctx: RuleContext,
): string | null {
  const { symbol } = ctx.checker.getTypeAtLocation(expression);
  return (symbol && getFunctionNames(ctx).get(symbol)) ?? null;
}

/** Whether an expression names an import from `fuchsiajs`, and not a variable or a wrapper. */
export function isFrameworkImport(expression: ts.Expression, ctx: RuleContext): boolean {
  const symbol = resolveSymbol(
    ctx.checker.getSymbolAtLocation(unwrapExpression(expression)),
    ctx.checker,
  );
  return symbol !== undefined && getFunctionNames(ctx).has(symbol);
}

export type DefinitionKind = "command" | "query" | "page" | "subscriber" | "saga" | "step" | "guard";

export interface DefinitionCall {
  readonly kind: DefinitionKind;
  readonly call: ts.CallExpression;
  /** `null` unless the argument is an inline object literal. */
  readonly config: ts.ObjectLiteralExpression | null;
}

export interface Definition extends DefinitionCall {
  readonly config: ts.ObjectLiteralExpression;
}

export const HANDLER_BY_KIND: Readonly<
  Record<DefinitionKind, "run" | "load" | "initialState" | "check">
> = {
  command: "run",
  query: "run",
  page: "load",
  subscriber: "run",
  saga: "initialState",
  step: "run",
  guard: "check",
};

/** The functions that run in a transaction, which saves at most one aggregate. */
const TRANSACTIONS_BY_KIND: Readonly<Partial<Record<DefinitionKind, readonly string[]>>> = {
  command: ["run"],
  subscriber: ["run"],
  step: ["run", "undo"],
  saga: ["onFailed"],
};

function isDefinitionKind(name: string | null): name is DefinitionKind {
  return name !== null && Object.hasOwn(HANDLER_BY_KIND, name);
}

export function toDefinitionCall(node: ts.Node, ctx: RuleContext): DefinitionCall | null {
  if (!ts.isCallExpression(node)) {
    return null;
  }
  const kind = getFrameworkFunctionName(node.expression, ctx);
  if (!isDefinitionKind(kind)) {
    return null;
  }
  const configArgument = node.arguments[kind === "step" ? 1 : 0];
  const argument = configArgument && unwrapExpression(configArgument);
  const config = argument && ts.isObjectLiteralExpression(argument) ? argument : null;
  return { kind, call: node, config };
}

export function forEachDescendant(root: ts.Node, visit: (node: ts.Node) => void): void {
  ts.forEachChild(root, (child) => {
    visit(child);
    forEachDescendant(child, visit);
  });
}

export function findDefinitionCalls(
  sourceFile: ts.SourceFile,
  ctx: RuleContext,
): DefinitionCall[] {
  const calls: DefinitionCall[] = [];
  forEachDescendant(sourceFile, (node) => {
    const call = toDefinitionCall(node, ctx);
    if (call) {
      calls.push(call);
    }
  });
  return calls;
}

export function findDefinitions(
  sourceFile: ts.SourceFile,
  kinds: readonly DefinitionKind[],
  ctx: RuleContext,
): Definition[] {
  return findDefinitionCalls(sourceFile, ctx).filter(
    (definition): definition is Definition =>
      definition.config !== null && kinds.includes(definition.kind),
  );
}

export interface ModuleReference {
  readonly node: ts.Node;
  /** `null` when the module is computed at run time. */
  readonly specifier: string | null;
  /** Where the specifier is written, or `null` when it is computed. */
  readonly specifierNode: ts.StringLiteralLike | null;
}

function toModuleReference(node: ts.Node): ModuleReference | null {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    const { moduleSpecifier } = node;
    return moduleSpecifier && ts.isStringLiteral(moduleSpecifier)
      ? { node, specifier: moduleSpecifier.text, specifierNode: moduleSpecifier }
      : null;
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)
      ? {
          node,
          specifier: node.argument.literal.text,
          specifierNode: node.argument.literal,
        }
      : null;
  }
  if (!ts.isCallExpression(node)) {
    return null;
  }
  const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
  const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
  if (!isDynamicImport && !isRequire) {
    return null;
  }
  const [argument] = node.arguments;
  const specifierNode = argument && ts.isStringLiteralLike(argument) ? argument : null;
  return { node, specifier: specifierNode && specifierNode.text, specifierNode };
}

/** Finds static and dynamic imports, re-exports, import types, and `require()`. */
export function findModuleReferences(sourceFile: ts.SourceFile): ModuleReference[] {
  const references: ModuleReference[] = [];
  forEachDescendant(sourceFile, (node) => {
    const reference = toModuleReference(node);
    if (reference) {
      references.push(reference);
    }
  });
  return references;
}

export interface FrameworkImport {
  readonly node: ts.Node;
  /** The name in `fuchsiajs`, also when the file uses another one. */
  readonly importedName: string;
}

/** Finds `namespace.<name>` for an `import * as namespace`. */
function findNamespaceMembers(
  sourceFile: ts.SourceFile,
  namespaceName: string,
): FrameworkImport[] {
  const members: FrameworkImport[] = [];
  forEachDescendant(sourceFile, (node) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === namespaceName
    ) {
      members.push({ node, importedName: node.name.text });
    }
  });
  return members;
}

/** Finds what a file imports or re-exports from `fuchsiajs`, without types. */
export function findFrameworkImports(sourceFile: ts.SourceFile): FrameworkImport[] {
  return sourceFile.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) {
      return [];
    }
    const { moduleSpecifier } = statement;
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : statement;
    if (
      !moduleSpecifier ||
      !ts.isStringLiteral(moduleSpecifier) ||
      moduleSpecifier.text !== FRAMEWORK_MODULE ||
      !clause ||
      clause.isTypeOnly
    ) {
      return [];
    }
    const bindings = ts.isImportClause(clause) ? clause.namedBindings : clause.exportClause;
    if (!bindings) {
      return [];
    }
    if (ts.isNamespaceImport(bindings)) {
      return findNamespaceMembers(sourceFile, bindings.name.text);
    }
    if (ts.isNamespaceExport(bindings)) {
      return [];
    }
    return [...bindings.elements]
      .filter(({ isTypeOnly }) => !isTypeOnly)
      .map((node) => ({ node, importedName: (node.propertyName ?? node.name).text }));
  });
}

export function getPropertyByName(
  obj: ts.ObjectLiteralExpression,
  name: string,
): ts.ObjectLiteralElementLike | undefined {
  return obj.properties.find(
    (prop) =>
      prop.name !== undefined &&
      (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
      prop.name.text === name,
  );
}

export function getFunctionProperty(
  obj: ts.ObjectLiteralExpression,
  name: string,
): HandlerNode | null {
  const prop = getPropertyByName(obj, name);
  if (!prop) {
    return null;
  }
  if (ts.isMethodDeclaration(prop)) {
    return prop;
  }
  if (
    ts.isPropertyAssignment(prop) &&
    (ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer))
  ) {
    return prop.initializer;
  }
  return null;
}

export interface TransactionBody {
  readonly config: ts.ObjectLiteralExpression;
  readonly body: ts.ConciseBody;
}

export function findTransactions(
  sourceFile: ts.SourceFile,
  ctx: RuleContext,
): TransactionBody[] {
  return findDefinitions(sourceFile, ["command", "subscriber", "step", "saga"], ctx).flatMap(
    ({ kind, config }) =>
      (TRANSACTIONS_BY_KIND[kind] ?? []).flatMap((name) => {
        const body = getFunctionProperty(config, name)?.body;
        return body ? [{ config, body }] : [];
      }),
  );
}

/** The declaration behind a symbol, also when it was imported. */
export function resolveSymbol(
  symbol: ts.Symbol | undefined,
  checker: ts.TypeChecker,
): ts.Symbol | undefined {
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

export function getPropertyType(
  type: ts.Type,
  propertyName: string,
  checker: ts.TypeChecker,
): ts.Type | undefined {
  const property = checker.getPropertyOfType(type, propertyName);
  return property && checker.getTypeOfSymbol(property);
}

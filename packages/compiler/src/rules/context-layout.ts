import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ContextLayout, SiteLayout, type ContextFile } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitionCalls,
  FRAMEWORK_MODULE,
  getFrameworkFunctionName,
  getFunctionProperty,
  getPropertyType,
  HANDLER_BY_KIND,
  isFrameworkImport,
  toDefinitionCall,
  unwrapExpression,
  type DefinitionCall,
  type DefinitionKind,
} from "./ast-helpers";
import { findUncheckedFiles } from "./unchecked-files";

const RULE_NAME = "context-layout";

type EntryFile = Extract<ContextFile, { kind: "entry" }>;
type DefinitionEntry = Exclude<EntryFile["entry"], "contract">;

const KINDS_BY_ENTRY: Readonly<
  Record<DefinitionEntry, readonly DefinitionKind[]>
> = {
  operation: ["command", "query"],
  page: ["page"],
  subscriber: ["subscriber"],
  saga: ["saga"],
};

/** Names of exported values. Exported types do not exist at run time. */
function listValueExports(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
): string[] {
  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) {
    return [];
  }
  return checker
    .getExportsOfModule(moduleSymbol)
    .filter((symbol) => {
      const target =
        symbol.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(symbol)
          : symbol;
      return (target.flags & ts.SymbolFlags.Value) !== 0;
    })
    .map((symbol) => symbol.name);
}

/** Finds the value in `export const <exportName> = <value>`. */
function findExportedValue(
  sourceFile: ts.SourceFile,
  exportName: string,
): ts.Expression | null {
  const declaration = sourceFile.statements
    .filter(ts.isVariableStatement)
    .filter((statement) =>
      statement.modifiers?.some(
        ({ kind }) => kind === ts.SyntaxKind.ExportKeyword,
      ),
    )
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === exportName);
  return declaration?.initializer ? unwrapExpression(declaration.initializer) : null;
}

function checkOnlyExport(
  filePath: string,
  exportName: string,
  kinds: readonly DefinitionKind[],
  ctx: RuleContext,
): Diagnostic[] {
  const sourceFile = ctx.program.getSourceFile(filePath);
  // findUncheckedFiles() reports a file that is not in the program.
  if (!sourceFile) {
    return [];
  }

  const value = findExportedValue(sourceFile, exportName);
  const definition = value && toDefinitionCall(value, ctx);
  const isOnlyExport =
    listValueExports(sourceFile, ctx.program.getTypeChecker()).length === 1;
  if (definition && kinds.includes(definition.kind) && isOnlyExport) {
    return [];
  }
  const expected = kinds.map(describeCall).join(" or ");
  return [
    createDiagnostic(
      sourceFile,
      sourceFile,
      RULE_NAME,
      `This file must export only "${exportName}", defined with ${expected}.`,
      `Write "export const ${exportName} = ${kinds.map(describeCall)[0]}", matching the file name, and export nothing else.`,
    ),
  ];
}

/** Whether an expression is `contract("<name>", { ... })`, with everything written inline. */
function isInlineContract(value: ts.Expression | null, name: string, ctx: RuleContext): boolean {
  if (
    !value ||
    !ts.isCallExpression(value) ||
    getFrameworkFunctionName(value.expression, ctx) !== "contract" ||
    !isFrameworkImport(value.expression, ctx)
  ) {
    return false;
  }
  const [contractName, config] = value.arguments;
  const objects = [
    config,
    ...(config && ts.isObjectLiteralExpression(config)
      ? config.properties.map((property) =>
          ts.isPropertyAssignment(property) ? property.initializer : undefined,
        )
      : []),
  ];
  return (
    contractName !== undefined &&
    ts.isStringLiteralLike(contractName) &&
    contractName.text === name &&
    objects.every(
      (object) =>
        object !== undefined &&
        ts.isObjectLiteralExpression(object) &&
        !object.properties.some(ts.isSpreadAssignment),
    )
  );
}

function checkContractFile(
  filePath: string,
  { name, exportName }: EntryFile,
  ctx: RuleContext,
): Diagnostic[] {
  const sourceFile = ctx.program.getSourceFile(filePath);
  if (!sourceFile) {
    return [];
  }
  const isOnlyExport = listValueExports(sourceFile, ctx.checker).length === 1;
  if (isOnlyExport && isInlineContract(findExportedValue(sourceFile, exportName), name, ctx)) {
    return [];
  }
  return [
    createDiagnostic(
      sourceFile,
      sourceFile,
      RULE_NAME,
      `This file must export only "${exportName}", defined with contract("${name}", { ... }).`,
      `Write "export const ${exportName} = contract("${name}", { methods: { ... }, events: { ... } })", with every method and event inline, and export nothing else but types.`,
    ),
  ];
}

/** The app finds adapters by what the file exports, so a file without one is a mistake. */
function checkAdapterFile(filePath: string, { program, checker }: RuleContext): Diagnostic[] {
  const sourceFile = program.getSourceFile(filePath);
  const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
  if (!sourceFile) {
    return [];
  }
  const exportsAdapter = (moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []).some(
    (symbol) => {
      const kind = getPropertyType(checker.getTypeOfSymbol(symbol), "kind", checker);
      return kind?.isStringLiteral() && kind.value === "adapter";
    },
  );
  return exportsAdapter
    ? []
    : [
        createDiagnostic(
          sourceFile,
          sourceFile,
          RULE_NAME,
          "A file named <name>.adapter.ts must export at least one adapter().",
          "Export the adapter, or remove .adapter from the name if the file only has helpers.",
        ),
      ];
}

function describeCall(kind: DefinitionKind): string {
  return kind === "step" ? 'step("<name>", { ... })' : `${kind}({ ... })`;
}

/** The other rules read definitions from source, so everything must be written inline. */
function checkDefinitionIsReadable(
  sourceFile: ts.SourceFile,
  { kind, call, config }: DefinitionCall,
  ctx: RuleContext,
): Diagnostic[] {
  if (!isFrameworkImport(call.expression, ctx)) {
    return [
      createDiagnostic(
        sourceFile,
        call,
        RULE_NAME,
        `${kind}() must be called as imported from "${FRAMEWORK_MODULE}", not through a variable or a wrapper.`,
        `Write import { ${kind} } from "${FRAMEWORK_MODULE}", and call ${kind}() directly.`,
      ),
    ];
  }
  if (!config || config.properties.some(ts.isSpreadAssignment)) {
    return [
      createDiagnostic(
        sourceFile,
        config ?? call,
        RULE_NAME,
        `${kind}() must receive an object literal that lists every property.`,
        "Write the properties inline, without variables or spreads.",
      ),
    ];
  }

  const handlerName = HANDLER_BY_KIND[kind];
  return getFunctionProperty(config, handlerName)
    ? []
    : [
        createDiagnostic(
          sourceFile,
          config,
          RULE_NAME,
          `${kind}() must define ${handlerName}() inline.`,
          `Write ${handlerName}() as a method or arrow function in the object literal.`,
        ),
      ];
}

function describeMisplacedFile(filePath: string, reason: string, fix: string): Diagnostic {
  return { file: filePath, rule: RULE_NAME, message: `Unexpected file. ${reason}`, fix };
}

function checkContextFile(
  contextsDir: string,
  path: string,
  ctx: RuleContext,
): Diagnostic[] {
  const filePath = join(contextsDir, path);
  const file = ContextLayout.classify(path);
  switch (file.kind) {
    case "misplaced":
      return [
        describeMisplacedFile(
          filePath,
          file.reason,
          "Rename or move the file; every module in a context belongs to one layer.",
        ),
      ];
    case "entry":
      return file.entry === "contract"
        ? checkContractFile(filePath, file, ctx)
        : checkOnlyExport(filePath, file.exportName, KINDS_BY_ENTRY[file.entry], ctx);
    case "support": {
      const step = ContextLayout.parseStepPath(path);
      if (step) {
        return checkOnlyExport(filePath, step.step, ["step"], ctx);
      }
      return ContextLayout.isAdapterFile(path) ? checkAdapterFile(filePath, ctx) : [];
    }
  }
}

function checkSiteFile(pagesDir: string, path: string, ctx: RuleContext): Diagnostic[] {
  const filePath = join(pagesDir, path);
  const file = SiteLayout.classify(path);
  switch (file.kind) {
    case "misplaced":
      return [
        describeMisplacedFile(
          filePath,
          file.reason,
          "Rename or move the file; src/pages/ has only pages, and subfolders for what they use.",
        ),
      ];
    case "entry":
      return checkOnlyExport(filePath, file.exportName, ["page"], ctx);
    case "support":
      return [];
  }
}

function listPaths(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();
}

export const contextLayoutRule: CheckRule = (ctx) => {
  const contextsDir = join(ctx.projectRoot, "src/contexts");
  if (!existsSync(contextsDir)) {
    return [
      {
        file: contextsDir,
        rule: RULE_NAME,
        message:
          "The contexts directory does not exist, so there is nothing to check.",
        fix: "Create it with: fuchsia new context <name>",
      },
    ];
  }

  const pagesDir = join(ctx.projectRoot, "src/pages");
  const sitePaths = existsSync(pagesDir) ? listPaths(pagesDir) : [];
  const checkedSourceFiles = ctx.sourceFiles.filter(
    ({ fileName }) =>
      ContextLayout.parseLocation(fileName, ctx.projectRoot) !== null ||
      SiteLayout.isSiteFile(fileName, ctx.projectRoot),
  );
  return [
    ...findUncheckedFiles(RULE_NAME, ctx),
    ...listPaths(contextsDir).flatMap((path) => checkContextFile(contextsDir, path, ctx)),
    ...sitePaths.flatMap((path) => checkSiteFile(pagesDir, path, ctx)),
    ...checkedSourceFiles.flatMap((sourceFile) =>
      findDefinitionCalls(sourceFile, ctx).flatMap((definition) =>
        checkDefinitionIsReadable(sourceFile, definition, ctx),
      ),
    ),
  ];
};

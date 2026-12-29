import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ContextLayout, SiteLayout, type ContextFile } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitionCalls,
  FRAMEWORK_MODULE,
  getFunctionProperty,
  HANDLER_BY_KIND,
  isFrameworkImport,
  toDefinitionCall,
  unwrapExpression,
  type DefinitionCall,
  type DefinitionKind,
} from "./ast-helpers";

const RULE_NAME = "context-layout";

type EntryFile = Extract<ContextFile, { kind: "entry" }>;

const KINDS_BY_ENTRY: Readonly<
  Record<EntryFile["entry"], readonly DefinitionKind[]>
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

/** Finds the definition in `export const <exportName> = <kind>({ ... })`. */
function findExportedDefinition(
  sourceFile: ts.SourceFile,
  exportName: string,
  ctx: RuleContext,
): DefinitionCall | null {
  const declaration = sourceFile.statements
    .filter(ts.isVariableStatement)
    .filter((statement) =>
      statement.modifiers?.some(
        ({ kind }) => kind === ts.SyntaxKind.ExportKeyword,
      ),
    )
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === exportName);
  return declaration?.initializer
    ? toDefinitionCall(unwrapExpression(declaration.initializer), ctx)
    : null;
}

function checkOnlyExport(
  filePath: string,
  exportName: string,
  kinds: readonly DefinitionKind[],
  ctx: RuleContext,
): Diagnostic[] {
  const sourceFile = ctx.program.getSourceFile(filePath);
  if (!sourceFile) {
    return [
      {
        file: filePath,
        rule: RULE_NAME,
        message:
          "This file is not part of the TypeScript project, so it cannot be checked.",
        fix: 'Include it in tsconfig.json, for example with "include": ["src"].',
      },
    ];
  }

  const definition = findExportedDefinition(sourceFile, exportName, ctx);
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
      return checkOnlyExport(filePath, file.exportName, KINDS_BY_ENTRY[file.entry], ctx);
    case "support": {
      const step = ContextLayout.parseStepPath(path);
      return step ? checkOnlyExport(filePath, step.step, ["step"], ctx) : [];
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
      return checkOnlyExport(filePath, file.exportName, KINDS_BY_ENTRY[file.entry], ctx);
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
    ...listPaths(contextsDir).flatMap((path) => checkContextFile(contextsDir, path, ctx)),
    ...sitePaths.flatMap((path) => checkSiteFile(pagesDir, path, ctx)),
    ...checkedSourceFiles.flatMap((sourceFile) =>
      findDefinitionCalls(sourceFile, ctx).flatMap((definition) =>
        checkDefinitionIsReadable(sourceFile, definition, ctx),
      ),
    ),
  ];
};

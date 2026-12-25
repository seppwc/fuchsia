import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ContextLayout, type ContextFile } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitionCalls,
  getFunctionProperty,
  HANDLER_BY_KIND,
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
  policy: ["policy"],
};

function findDefaultExport(sourceFile: ts.SourceFile): DefinitionCall | null {
  const assignment = sourceFile.statements.find(
    (statement): statement is ts.ExportAssignment =>
      ts.isExportAssignment(statement) && !statement.isExportEquals,
  );
  return assignment
    ? toDefinitionCall(unwrapExpression(assignment.expression))
    : null;
}

function checkEntryFile(
  filePath: string,
  { entry }: EntryFile,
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

  const kinds = KINDS_BY_ENTRY[entry];
  const definition = findDefaultExport(sourceFile);
  if (definition && kinds.includes(definition.kind)) {
    return [];
  }
  const expected = kinds.map((kind) => `${kind}({ ... })`).join(" or ");
  return [
    createDiagnostic(
      sourceFile,
      sourceFile,
      RULE_NAME,
      `This file must default-export ${expected}.`,
      `Write "export default ${kinds[0]}({ ... })" directly, without a variable or wrapper.`,
    ),
  ];
}

/** The other rules read definitions from source, so everything must be written inline. */
function checkDefinitionIsInline(
  sourceFile: ts.SourceFile,
  { kind, call, config }: DefinitionCall,
): Diagnostic[] {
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
        {
          file: filePath,
          rule: RULE_NAME,
          message: `Unexpected file. ${file.reason}`,
          fix: "Rename or move the file; every module in a context belongs to one layer.",
        },
      ];
    case "entry":
      return checkEntryFile(filePath, file, ctx);
    case "support":
      return [];
  }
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

  const paths = readdirSync(contextsDir, {
    recursive: true,
    encoding: "utf8",
  }).sort();
  const contextSourceFiles = ctx.sourceFiles.filter(
    ({ fileName }) =>
      ContextLayout.parseLocation(fileName, ctx.projectRoot) !== null,
  );
  return [
    ...paths.flatMap((path) => checkContextFile(contextsDir, path, ctx)),
    ...contextSourceFiles.flatMap((sourceFile) =>
      findDefinitionCalls(sourceFile).flatMap((definition) =>
        checkDefinitionIsInline(sourceFile, definition),
      ),
    ),
  ];
};

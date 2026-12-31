import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  FRAMEWORK_MODULE,
  findModuleReferences,
  isOwnProjectReference,
  unwrapExpression,
} from "./ast-helpers";

const RULE_NAME = "port-declaration";

function isPortDeclaration(declaration: ts.VariableDeclaration): boolean {
  const call =
    declaration.initializer && unwrapExpression(declaration.initializer);
  if (
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    call.arguments.length !== 1
  ) {
    return false;
  }

  const [argument] = call.arguments;
  switch (call.expression.text) {
    case "readPort":
    case "writePort":
      return ts.isStringLiteral(argument!);
    case "repository":
      return ts.isIdentifier(argument!);
    default:
      return false;
  }
}

function isAllowedStatement(statement: ts.Statement): boolean {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.every(isPortDeclaration);
  }
  if (ts.isExportDeclaration(statement)) {
    const exportsNothing =
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause) &&
      statement.exportClause.elements.length === 0;
    return statement.isTypeOnly || exportsNothing;
  }
  return (
    ts.isImportDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement)
  );
}

function checkPortFile(
  sourceFile: ts.SourceFile,
  ctx: RuleContext,
): Diagnostic[] {
  const logic = sourceFile.statements
    .filter((statement) => !isAllowedStatement(statement))
    .map((statement) =>
      createDiagnostic(
        sourceFile,
        statement,
        RULE_NAME,
        "ports/ may contain only readPort(), writePort(), and repository() declarations and types.",
        "A port is only an interface. Move business rules to domain/, and code that talks to the outside to an adapter() in adapters/.",
      ),
    );
  const outsideImports = findModuleReferences(sourceFile)
    .filter(
      ({ specifier }) =>
        specifier !== null &&
        specifier !== FRAMEWORK_MODULE &&
        !isOwnProjectReference(specifier, sourceFile, ctx),
    )
    .map(({ node, specifier }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Ports must not import "${specifier}".`,
        "Describe what the application needs in its own types, and use the package in adapters/.",
      ),
    );
  return [...logic, ...outsideImports];
}

/** Keeps `ports/` to interfaces, so that logic is in `domain/` or `adapters/`. */
export const portDeclarationRule: CheckRule = (ctx) =>
  ctx.sourceFiles
    .filter(
      ({ fileName }) =>
        ContextLayout.parseLocation(fileName, ctx.projectRoot)?.layer ===
        "ports",
    )
    .flatMap((sourceFile) => checkPortFile(sourceFile, ctx));

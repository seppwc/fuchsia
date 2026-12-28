import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import { createDiagnostic, findModuleReferences, FRAMEWORK_MODULE } from "./ast-helpers";

const RULE_NAME = "global-roles";
const DEFINE_ROLES = "defineRoles";

function importsDefineRoles(node: ts.Node): boolean {
  if (!ts.isImportDeclaration(node)) {
    return false;
  }
  const bindings = node.importClause?.namedBindings;
  return (
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.some(({ name, propertyName }) => (propertyName ?? name).text === DEFINE_ROLES)
  );
}

function checkContextFile(sourceFile: ts.SourceFile): Diagnostic[] {
  return findModuleReferences(sourceFile)
    .filter(({ node, specifier }) => specifier === FRAMEWORK_MODULE && importsDefineRoles(node))
    .map(({ node }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        "Contexts must not define roles, because an actor has one role in the whole application.",
        "Call defineRoles() in src/access/roles.ts, and import the roles from there.",
      ),
    );
}

/** Every context can import this file, so it must not give them access to anything else. */
function checkRolesFile(sourceFile: ts.SourceFile): Diagnostic[] {
  return findModuleReferences(sourceFile)
    .filter(({ specifier }) => specifier !== FRAMEWORK_MODULE)
    .map(({ node }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `src/access/roles.ts may import only "${FRAMEWORK_MODULE}".`,
        "Keep only defineRoles() in this file, and move everything else to another one.",
      ),
    );
}

function checkFile(sourceFile: ts.SourceFile, { projectRoot }: RuleContext): Diagnostic[] {
  if (ContextLayout.isRolesFile(sourceFile.fileName, projectRoot)) {
    return checkRolesFile(sourceFile);
  }
  return ContextLayout.parseLocation(sourceFile.fileName, projectRoot)
    ? checkContextFile(sourceFile)
    : [];
}

/** Keeps the roles of the application in `src/access/roles.ts`, where contexts share them. */
export const globalRolesRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => checkFile(sourceFile, ctx));

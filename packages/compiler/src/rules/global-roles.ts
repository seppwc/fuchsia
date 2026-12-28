import { ContextLayout, SiteLayout } from "fuchsiajs";
import type ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findFrameworkImports,
  findModuleReferences,
  FRAMEWORK_MODULE,
} from "./ast-helpers";

const RULE_NAME = "global-roles";
const DEFINE_ROLES = "defineRoles";

function checkNoRoleDefinition(sourceFile: ts.SourceFile): Diagnostic[] {
  return findFrameworkImports(sourceFile)
    .filter(({ importedName }) => importedName === DEFINE_ROLES)
    .map(({ node }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        "Roles must be defined in src/access/roles.ts, because an actor has one role in the whole application.",
        "Move defineRoles() to that file, and import the roles from there.",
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
  const sharesRoles =
    ContextLayout.parseLocation(sourceFile.fileName, projectRoot) !== null ||
    SiteLayout.isSiteFile(sourceFile.fileName, projectRoot);
  return sharesRoles ? checkNoRoleDefinition(sourceFile) : [];
}

/** Keeps the roles of the application in `src/access/roles.ts`, where contexts share them. */
export const globalRolesRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => checkFile(sourceFile, ctx));

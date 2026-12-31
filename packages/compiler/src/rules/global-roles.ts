import { ContextLayout, SiteLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findFrameworkImports,
  findModuleReferences,
  forEachDescendant,
  FRAMEWORK_MODULE,
} from "./ast-helpers";
import { findImpurities } from "./domain-purity";

const RULE_NAME = "global-roles";
const DEFINE_ROLES = "defineRoles";
const ROLES_FILE_FIX =
  "Keep only defineRoles() in this file, and move everything else to another one.";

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

function hasCode(node: ts.Node): boolean {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isAccessor(node) ||
    ts.isClassLike(node)
  );
}

function findFunctions(sourceFile: ts.SourceFile): ts.Node[] {
  const functions: ts.Node[] = [];
  forEachDescendant(sourceFile, (node) => {
    if (hasCode(node)) {
      functions.push(node);
    }
  });
  return functions;
}

/** Every context can import this file, so it must not give them access to anything else. */
function checkRolesFile(sourceFile: ts.SourceFile, ctx: RuleContext): Diagnostic[] {
  const functions = findFunctions(sourceFile).map((node) =>
    createDiagnostic(
      sourceFile,
      node,
      RULE_NAME,
      "src/access/roles.ts must not contain functions or classes.",
      `${ROLES_FILE_FIX} A decision about access goes in a guard(), and a helper in src/shared/.`,
    ),
  );
  const impurities = findImpurities(sourceFile, ctx).map(({ node, name }) =>
    createDiagnostic(
      sourceFile,
      node,
      RULE_NAME,
      `src/access/roles.ts must not use ${name}.`,
      ROLES_FILE_FIX,
    ),
  );
  const imports = findModuleReferences(sourceFile)
    .filter(({ specifier }) => specifier !== FRAMEWORK_MODULE)
    .map(({ node }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `src/access/roles.ts may import only "${FRAMEWORK_MODULE}".`,
        ROLES_FILE_FIX,
      ),
    );
  return [...imports, ...functions, ...impurities];
}

function checkFile(sourceFile: ts.SourceFile, ctx: RuleContext): Diagnostic[] {
  const { projectRoot } = ctx;
  if (ContextLayout.isRolesFile(sourceFile.fileName, projectRoot)) {
    return checkRolesFile(sourceFile, ctx);
  }
  const sharesRoles =
    ContextLayout.parseLocation(sourceFile.fileName, projectRoot) !== null ||
    SiteLayout.isSiteFile(sourceFile.fileName, projectRoot);
  return sharesRoles ? checkNoRoleDefinition(sourceFile) : [];
}

/** Keeps the roles of the application in `src/access/roles.ts`, where contexts share them. */
export const globalRolesRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => checkFile(sourceFile, ctx));

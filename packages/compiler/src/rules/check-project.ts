import { isTeamRule, type TeamRule } from "fuchsiajs/rules";
import ts from "typescript";
import { loadProjectConfig } from "../config/project-config";
import {
  createProjectProgram,
  type CheckRule,
  type Diagnostic,
  type RuleContext,
} from "../program";
import { COMPILER_VERSION } from "../version";
import { actionResultRule } from "./action-result";
import { contextBoundaryRule } from "./context-boundary";
import { contextLayoutRule } from "./context-layout";
import { definitionLocationRule } from "./definition-location";
import { domainLoopsRule } from "./domain-loops";
import { domainPurityRule } from "./domain-purity";
import { singleCreateRule } from "./factories/single-create";
import { useFactoryRule } from "./factories/use-factory";
import { globalRolesRule } from "./global-roles";
import { importPathsRule } from "./import-paths";
import { contextContractRule } from "./contracts/context-contracts";
import { noRehydrateRule } from "./no-rehydrate";
import { operationRulesRule } from "./operation-rules";
import { adapterIoRule } from "./adapters-only/adapter-io";
import { packageImportsRule } from "./adapters-only/package-imports";
import { portDeclarationRule } from "./port-declaration";
import { portUsageRule } from "./port-usage";
import { sagaStepsRule } from "./saga-steps";
import { successExampleRule } from "./success-example";
import { templateAndPublicRule } from "./template-and-public";
import { thinRunRule } from "./thin-run";
import { runTeamRule } from "../team-rules/run-team-rule";
import { expireWarning } from "./warnings";

export { actionResultRule } from "./action-result";
export { contextBoundaryRule } from "./context-boundary";
export { contextLayoutRule } from "./context-layout";
export { definitionLocationRule } from "./definition-location";
export { domainLoopsRule } from "./domain-loops";
export { domainPurityRule } from "./domain-purity";
export { singleCreateRule } from "./factories/single-create";
export { useFactoryRule } from "./factories/use-factory";
export { globalRolesRule } from "./global-roles";
export { importPathsRule } from "./import-paths";
export { contextContractRule } from "./contracts/context-contracts";
export { noRehydrateRule } from "./no-rehydrate";
export { operationRulesRule } from "./operation-rules";
export { adapterIoRule } from "./adapters-only/adapter-io";
export { packageImportsRule } from "./adapters-only/package-imports";
export { portDeclarationRule } from "./port-declaration";
export { portUsageRule } from "./port-usage";
export { sagaStepsRule } from "./saga-steps";
export { successExampleRule } from "./success-example";
export { templateAndPublicRule } from "./template-and-public";
export { thinRunRule } from "./thin-run";

export interface CheckProjectOptions {
  readonly rules?: readonly CheckRule[];
  readonly extraRules?: readonly (CheckRule | TeamRule)[];
  readonly typeCheck?: boolean;
}

/** What `checkProject()` found. */
export interface CheckedDiagnostic extends Diagnostic {
  /** A warning does not fail `fuchsia check`. */
  readonly severity: "error" | "warning";
}

export const DEFAULT_CHECK_RULES: readonly CheckRule[] = Object.freeze([
  contextLayoutRule,
  definitionLocationRule,
  contextBoundaryRule,
  importPathsRule,
  contextContractRule,
  packageImportsRule,
  adapterIoRule,
  globalRolesRule,
  domainPurityRule,
  domainLoopsRule,
  portDeclarationRule,
  portUsageRule,
  actionResultRule,
  noRehydrateRule,
  useFactoryRule,
  singleCreateRule,
  sagaStepsRule,
  thinRunRule,
  operationRulesRule,
  successExampleRule,
  templateAndPublicRule,
]);

function collectTypeScriptDiagnostics(ctx: RuleContext): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const projectFileSet = new Set(ctx.sourceFiles.map((sf) => sf.fileName));
  const tsDiagnostics = ts.getPreEmitDiagnostics(ctx.program);

  for (const diag of tsDiagnostics) {
    if (!diag.file || !projectFileSet.has(diag.file.fileName)) {
      continue;
    }
    const message = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
    const pos =
      diag.start !== undefined
        ? diag.file.getLineAndCharacterOfPosition(diag.start)
        : undefined;
    diagnostics.push({
      file: diag.file.fileName,
      line: pos ? pos.line + 1 : undefined,
      column: pos ? pos.character + 1 : undefined,
      rule: "typescript",
      message,
      fix: "Fix the TypeScript type or syntax error reported by the compiler.",
    });
  }

  return diagnostics;
}

function withSeverity(
  diagnostic: Diagnostic,
  warningRules: readonly string[],
): CheckedDiagnostic {
  const current = expireWarning(diagnostic, COMPILER_VERSION);
  if (warningRules.includes(current.rule)) {
    return { ...current, failsFrom: undefined, severity: "warning" };
  }
  return { ...current, severity: current.failsFrom === undefined ? "error" : "warning" };
}

/** Runs the rules on a project, as its `fuchsia.config.json` configures them. */
export function checkProject(
  projectRoot: string,
  options: CheckProjectOptions = {},
): CheckedDiagnostic[] {
  const { disabledRules, warningRules } = loadProjectConfig(projectRoot);
  const isOff = (ruleName: string) => disabledRules.includes(ruleName);
  const ctx = createProjectProgram(projectRoot);
  const rules = [...(options.rules ?? DEFAULT_CHECK_RULES), ...(options.extraRules ?? [])].filter(
    (rule) => !isTeamRule(rule) || !isOff(rule.name),
  );
  const diagnostics: Diagnostic[] = [];

  if (options.typeCheck !== false) {
    diagnostics.push(...collectTypeScriptDiagnostics(ctx));
  }

  for (const rule of rules) {
    diagnostics.push(...(isTeamRule(rule) ? runTeamRule(rule, ctx) : rule(ctx)));
  }

  return diagnostics
    .filter(({ rule }) => !isOff(rule))
    .map((diagnostic) => withSeverity(diagnostic, warningRules));
}

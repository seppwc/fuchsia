export { COMPILER_VERSION } from "./version";

export { findAppEntry } from "./build/app-entry";
export {
  buildProject,
  type BuildProjectOptions,
  type BuildProjectResult,
} from "./build/build-project";
export {
  CONFIGURABLE_RULES,
  loadProjectConfig,
  REQUIRED_RULES,
  type ConfigurableRule,
  type ProjectConfig,
} from "./config/project-config";
export {
  createProjectProgram,
  type CheckRule,
  type Diagnostic,
  type RuleContext,
  type Version,
} from "./program";
export {
  actionResultRule,
  adapterIoRule,
  checkProject,
  contextBoundaryRule,
  contextLayoutRule,
  DEFAULT_CHECK_RULES,
  definitionLocationRule,
  domainLoopsRule,
  domainPurityRule,
  globalRolesRule,
  importPathsRule,
  contextContractRule,
  noRehydrateRule,
  operationRulesRule,
  packageImportsRule,
  portDeclarationRule,
  portUsageRule,
  sagaStepsRule,
  singleCreateRule,
  successExampleRule,
  templateAndPublicRule,
  thinRunRule,
  useFactoryRule,
  type CheckedDiagnostic,
  type CheckProjectOptions,
} from "./rules/check-project";
export type {
  CodeFinder,
  DefinitionFunction,
  FoundCode,
  FoundDefinition,
  FoundGlobal,
  FoundImport,
} from "./team-rules/code-finder";
export { loadTeamRules } from "./team-rules/load-team-rules";
export {
  rule,
  type RuleProblem,
  type TeamRule,
  type TeamRuleConfig,
  type TeamRuleContext,
} from "./team-rules/rule";
export type { TeamRuleName } from "./team-rules/rule-name";
export { testRule } from "./team-rules/test-rule";

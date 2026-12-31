export { COMPILER_VERSION, TYPESCRIPT_VERSION } from "./version";

export { findAppEntry } from "./build/app-entry";
export {
  buildProject,
  type BuildProjectOptions,
  type BuildProjectResult,
} from "./build/build-project";
export {
  buildContextPackage,
  type BuildContextPackageOptions,
  type BuildContextPackageResult,
} from "./build/context-package/build-context-package";
export {
  CONFIG_FILE,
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
  checkProgram,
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
  uniqueEventsRule,
  useFactoryRule,
  type CheckedDiagnostic,
  type CheckProjectOptions,
} from "./rules/check-project";
export { loadTeamRules } from "./team-rules/load-team-rules";
export { testRule } from "./team-rules/test-rule";

export { COMPILER_VERSION } from "./version";

export { findAppEntry } from "./build/app-entry";
export {
  buildProject,
  type BuildProjectOptions,
  type BuildProjectResult,
} from "./build/build-project";
export {
  createProjectProgram,
  type CheckRule,
  type Diagnostic,
  type RuleContext,
  type Version,
} from "./program";
export {
  actionResultRule,
  checkProject,
  contextBoundaryRule,
  contextLayoutRule,
  DEFAULT_CHECK_RULES,
  definitionLocationRule,
  domainPurityRule,
  globalRolesRule,
  importPathsRule,
  operationRulesRule,
  portDeclarationRule,
  portUsageRule,
  sagaStepsRule,
  singleCreateRule,
  templateAndPublicRule,
  thinRunRule,
  useFactoryRule,
  type CheckProjectOptions,
} from "./rules/check-project";

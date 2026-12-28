export const COMPILER_VERSION = "0.1.0";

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

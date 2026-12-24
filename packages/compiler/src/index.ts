export const COMPILER_VERSION = "0.0.1";

export {
  buildProject,
  type BuildProjectOptions,
  type BuildProjectResult,
} from "./build/asset-builder";
export {
  createProjectProgram,
  type CheckRule,
  type Diagnostic,
  type RuleContext,
} from "./program";
export {
  checkProject,
  contextBoundaryRule,
  DEFAULT_CHECK_RULES,
  domainAndPortsRule,
  operationRulesRule,
  templateAndPublicRule,
  thinRunRule,
  type CheckProjectOptions,
} from "./rules/check-project";

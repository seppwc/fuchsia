export const COMPILER_VERSION = "0.0.1";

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
  thinRunRule,
  type CheckProjectOptions,
} from "./rules/check-project";

export const COMPILER_VERSION = "0.1.0";

export { findAppEntry } from "./app-entry";
export {
  buildProject,
  type BuildProjectOptions,
  type BuildProjectResult,
} from "./build-project";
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
  domainPurityRule,
  operationRulesRule,
  portDeclarationRule,
  portUsageRule,
  templateAndPublicRule,
  thinRunRule,
  type CheckProjectOptions,
} from "./rules/check-project";

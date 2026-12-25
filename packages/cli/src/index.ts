export const CLI_VERSION = "0.1.0";

export {
  runBuildCommand,
  type BuildCommandOptions,
  type BuildCommandResult,
} from "./commands/build";
export { runCheckCommand, type CheckCommandResult } from "./commands/check";
export {
  runDevCommand,
  type DevCommandOptions,
  type DevHandle,
} from "./commands/dev";
export {
  runNewCommand,
  scaffoldContext,
  scaffoldOperation,
  type ScaffoldOperationKind,
  type ScaffoldResult,
} from "./commands/new";

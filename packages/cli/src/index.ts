export const CLI_VERSION = "0.1.0";

export {
  runBuildCommand,
  type BuildCommandOptions,
  type BuildCommandResult,
} from "./commands/build";
export { runCheckCommand, type CheckCommandResult } from "./commands/check";
export { runRpcTypesCommand, type RpcTypesCommandResult } from "./commands/rpc-types";
export { renderRpcTypes } from "./commands/rpc-types-renderer";
export {
  runDevCommand,
  type DevCommandOptions,
  type DevHandle,
} from "./commands/dev";
export {
  runNewCommand,
  SCAFFOLD_KINDS,
  type ScaffoldKind,
  type ScaffoldResult,
} from "./commands/new";

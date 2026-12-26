export const CLI_VERSION = "0.1.0";

export {
  runBuildCommand,
  type BuildCommandOptions,
  type BuildCommandResult,
} from "./commands/build/build";
export { runCheckCommand, type CheckCommandResult } from "./commands/check/check";
export {
  runRpcTypesCommand,
  type RpcTypesCommandOptions,
  type RpcTypesCommandResult,
} from "./commands/rpc-types/rpc-types";
export { renderRpcTypes } from "./commands/rpc-types/rpc-types-renderer";
export {
  runDevCommand,
  type DevCommandOptions,
  type DevHandle,
} from "./commands/dev/dev";
export {
  runNewCommand,
  SCAFFOLD_KINDS,
  type ScaffoldKind,
  type ScaffoldResult,
} from "./commands/new/new";

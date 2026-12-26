export const CLI_VERSION = "0.1.0";

export type {
  CliCommand,
  CommandContext,
  TextOutput,
} from "./command-line/cli-command";
export { BuildCommand } from "./commands/build/build-command";
export { CheckCommand } from "./commands/check/check-command";
export { DevCommand } from "./commands/dev/dev-command";
export { NewCommand } from "./commands/new/new-command";
export {
  SCAFFOLD_KINDS,
  type ScaffoldKind,
} from "./commands/new/templates/scaffold-templates";
export { RpcTypesCommand } from "./commands/rpc-types/rpc-types-command";
export { renderRpcTypes } from "./commands/rpc-types/rpc-types-renderer";

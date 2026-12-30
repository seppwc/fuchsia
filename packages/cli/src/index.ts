export const CLI_VERSION = "0.1.0";

export {
  ProjectChecker,
  type ProjectCheckOptions,
  type ProjectCheckResult,
} from "./commands/check/project-checker";
export { DevServer, type DevServerOptions } from "./commands/dev/dev-server";
export { Scaffolder } from "./commands/new/scaffolder";
export type { ScaffoldResult } from "./commands/new/targets/create-files";
export {
  SCAFFOLD_KINDS,
  type ScaffoldKind,
} from "./commands/new/templates/scaffold-templates";
export {
  RpcClientGenerator,
  type GeneratedRpcClient,
  type RpcClientGeneratorOptions,
} from "./commands/rpc-types/rpc-client-generator";

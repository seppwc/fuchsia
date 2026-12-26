import { buildProject, type BuildProjectResult } from "@fuchsiajs/compiler";

export interface BuildCommandOptions {
  readonly outDir?: string;
}

export type BuildCommandResult = BuildProjectResult;

export function runBuildCommand(
  projectRoot: string,
  options: BuildCommandOptions = {},
): BuildCommandResult {
  return buildProject({
    projectRoot,
    ...(options.outDir !== undefined ? { outDir: options.outDir } : {}),
  });
}

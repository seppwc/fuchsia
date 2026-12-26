import { relative } from "node:path";
import { runBuildCommand } from "./build";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parseOut } from "../../command-line/options";

export class BuildCommand implements CliCommand {
  readonly names = ["build"];
  readonly usage = ["build [--out <dir>]"];

  async run(
    args: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const outDir = parseOut(args);
    const result = runBuildCommand(
      projectRoot,
      outDir !== undefined ? { outDir } : {},
    );
    const outLabel = relative(projectRoot, result.outDir) || "dist";
    stdout.write(
      `Built ${result.emittedFiles.length} file(s), ${result.copiedAssets.length} asset(s), ${result.copiedTemplates.length} template(s) -> ${outLabel}\n`,
    );
    return EXIT_SUCCESS;
  }
}

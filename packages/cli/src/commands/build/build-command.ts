import { relative } from "node:path";
import { buildProject, type BuildProjectResult } from "@fuchsiajs/compiler";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";

export class BuildCommand implements CliCommand {
  readonly names = ["build"];
  readonly usage = ["build [--out <dir>]"];
  readonly options = ["--out"];

  async run(
    args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const outDir = args.path("--out");
    const result = buildProject({
      projectRoot,
      ...(outDir !== undefined ? { outDir } : {}),
    });
    stdout.write(this.renderSummary(result, projectRoot));
    return EXIT_SUCCESS;
  }

  private renderSummary(
    { outDir, emittedFiles, copiedAssets, copiedTemplates }: BuildProjectResult,
    projectRoot: string,
  ): string {
    const outLabel = relative(projectRoot, outDir) || "dist";
    return `Built ${emittedFiles.length} file(s), ${copiedAssets.length} asset(s), ${copiedTemplates.length} template(s) -> ${outLabel}\n`;
  }
}

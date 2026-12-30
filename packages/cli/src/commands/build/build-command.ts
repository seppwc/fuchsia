import { relative, sep } from "node:path";
import {
  buildContextPackage,
  buildProject,
  type BuildContextPackageResult,
  type BuildProjectResult,
} from "@fuchsiajs/compiler";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";

export class BuildCommand implements CliCommand {
  readonly names = ["build"];
  readonly usage = ["build [--out <dir>]", "build --context <name> [--out <dir>]"];
  readonly options = ["--out", "--context"];

  async run(
    args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const outDir = args.path("--out");
    const options = { projectRoot, ...(outDir !== undefined ? { outDir } : {}) };
    const context = args.name("--context");
    stdout.write(
      context === undefined
        ? this.renderSummary(buildProject(options), projectRoot)
        : this.renderPackageSummary(buildContextPackage({ ...options, context }), projectRoot),
    );
    return EXIT_SUCCESS;
  }

  private renderPackageSummary(
    { entry, emittedFiles }: BuildContextPackageResult,
    projectRoot: string,
  ): string {
    const entryLabel = relative(projectRoot, entry).split(sep).join("/");
    return `Built ${emittedFiles.length} file(s). Set "exports" in package.json to "./${entryLabel}".\n`;
  }

  private renderSummary(
    { outDir, emittedFiles, copiedAssets, copiedTemplates }: BuildProjectResult,
    projectRoot: string,
  ): string {
    const outLabel = relative(projectRoot, outDir) || "dist";
    return `Built ${emittedFiles.length} file(s), ${copiedAssets.length} asset(s), ${copiedTemplates.length} template(s) -> ${outLabel}\n`;
  }
}

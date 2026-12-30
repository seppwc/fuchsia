import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { Scaffolder } from "./scaffolder";
import { KINDS_WITH_FOLDERS, SCAFFOLD_KINDS } from "./templates/scaffold-templates";

export class NewCommand implements CliCommand {
  readonly names = ["new"];
  readonly usage = [
    "new app <name>",
    "new context <name>",
    `new <${SCAFFOLD_KINDS.join("|")}> <context>/<name>`,
    `new <${KINDS_WITH_FOLDERS.join("|")}> <context>/<folder>/<name>`,
    "new page <name>",
    "new step <context>/<saga>/<name>",
    "new rule <team>/<name>",
    "new agents",
  ];
  readonly options = [];

  async run(
    { positionals }: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const [kind = "", ...targetArgs] = positionals;
    const { createdFiles } = new Scaffolder(projectRoot).create(
      kind,
      ...targetArgs,
    );
    for (const file of createdFiles) {
      stdout.write(`created ${file}\n`);
    }
    return EXIT_SUCCESS;
  }
}

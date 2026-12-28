import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { Scaffolder } from "./scaffolder";
import { SCAFFOLD_KINDS } from "./templates/scaffold-templates";

export class NewCommand implements CliCommand {
  readonly names = ["new"];
  readonly usage = [
    "new app <name>",
    "new context <name>",
    `new <${SCAFFOLD_KINDS.join("|")}> <context>/<name>`,
    "new page <name>",
    "new step <context>/<saga>/<name>",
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

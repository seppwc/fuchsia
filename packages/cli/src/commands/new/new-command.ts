import { runNewCommand, SCAFFOLD_KINDS } from "./new";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";

export class NewCommand implements CliCommand {
  readonly names = ["new"];
  readonly usage = [
    "new app <name>",
    "new context <name>",
    `new <${SCAFFOLD_KINDS.join("|")}> <context>/<name>`,
    "new agents",
  ];

  async run(
    args: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const { createdFiles } = runNewCommand(args, projectRoot);
    for (const file of createdFiles) {
      stdout.write(`created ${file}\n`);
    }
    return EXIT_SUCCESS;
  }
}

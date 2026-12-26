import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { AgentsTarget } from "./targets/agents-target";
import { AppTarget } from "./targets/app-target";
import { ContextFileTarget } from "./targets/context-file-target";
import { ContextTarget } from "./targets/context-target";
import type { NewTarget } from "./targets/new-target";
import { SCAFFOLD_KINDS } from "./templates/scaffold-templates";

export class NewCommand implements CliCommand {
  readonly names = ["new"];
  readonly usage = [
    "new app <name>",
    "new context <name>",
    `new <${SCAFFOLD_KINDS.join("|")}> <context>/<name>`,
    "new agents",
  ];

  private readonly targets: readonly NewTarget[] = [
    new AppTarget(),
    new ContextTarget(),
    ...SCAFFOLD_KINDS.map((kind) => new ContextFileTarget(kind)),
    new AgentsTarget(),
  ];

  async run(
    [kind = "", ...targetArgs]: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const { createdFiles } = this.findTarget(kind).create(
      projectRoot,
      targetArgs,
    );
    for (const file of createdFiles) {
      stdout.write(`created ${file}\n`);
    }
    return EXIT_SUCCESS;
  }

  private findTarget(kind: string): NewTarget {
    const target = this.targets.find((candidate) => candidate.kind === kind);
    if (!target) {
      const kinds = this.targets.map((candidate) => candidate.kind).join(", ");
      throw new Error(
        `Unknown "new" target "${kind}". Expected one of: ${kinds}.`,
      );
    }
    return target;
  }
}

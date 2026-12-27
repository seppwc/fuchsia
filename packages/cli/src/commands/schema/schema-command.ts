import { join } from "node:path";
import { buildSchemaDocument, loadContexts } from "fuchsiajs";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { printJson } from "../../command-line/json-output";

/** Describes the operations of the project, without running the app. */
export class SchemaCommand implements CliCommand {
  readonly names = ["schema"];
  readonly usage = ["schema"];
  readonly options = [];

  async run(
    _args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    await printJson(stdout, async () => {
      const { operations } = await loadContexts(
        join(projectRoot, "src/contexts"),
      );
      return buildSchemaDocument(operations);
    });
    return EXIT_SUCCESS;
  }
}

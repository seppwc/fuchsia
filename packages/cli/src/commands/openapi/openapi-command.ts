import { join } from "node:path";
import { buildOpenApiDocument, loadContexts } from "fuchsiajs/runtime";
import { readAppInfo } from "fuchsiajs/internal";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { printJson } from "../../command-line/json-output";
import { enableAliases } from "../../import-aliases/enable-aliases";

/** Describes the operations of the project as OpenAPI, without running the app. */
export class OpenApiCommand implements CliCommand {
  readonly names = ["openapi"];
  readonly usage = ["openapi"];
  readonly options = [];

  async run(
    _args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    await printJson(stdout, async () => {
      await enableAliases();
      const { operations } = await loadContexts(
        join(projectRoot, "src/contexts"),
      );
      return buildOpenApiDocument(operations, readAppInfo(projectRoot));
    });
    return EXIT_SUCCESS;
  }
}

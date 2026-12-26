import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";

export class VersionCommand implements CliCommand {
  readonly names = ["--version", "-v"];
  readonly usage = ["--version"];
  readonly options = [];

  constructor(private readonly version: string) {}

  async run(
    _args: CommandArguments,
    { stdout }: CommandContext,
  ): Promise<number> {
    stdout.write(`${this.version}\n`);
    return EXIT_SUCCESS;
  }
}

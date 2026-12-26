import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";

export class VersionCommand implements CliCommand {
  readonly names = ["--version", "-v"];
  readonly usage = ["--version"];

  constructor(private readonly version: string) {}

  async run(
    _args: readonly string[],
    { stdout }: CommandContext,
  ): Promise<number> {
    stdout.write(`${this.version}\n`);
    return EXIT_SUCCESS;
  }
}

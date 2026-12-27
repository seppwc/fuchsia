import { CommandArguments } from "./command-arguments";
import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "./cli-command";

const HELP_FLAGS = ["--help", "-h"];

/** Selects the command that the first argument names, and runs it. */
export class CommandLine {
  constructor(
    private readonly version: string,
    private readonly commands: readonly CliCommand[],
  ) {}

  async run(argv: readonly string[], context: CommandContext): Promise<number> {
    const [name, ...args] = argv;
    if (!name || HELP_FLAGS.includes(name)) {
      context.stdout.write(this.renderHelp());
      return EXIT_SUCCESS;
    }

    const command = this.commands.find(({ names }) => names.includes(name));
    if (!command) {
      context.stderr.write(`Unknown command: ${name}\n`);
      context.stdout.write(this.renderHelp());
      return EXIT_FAILURE;
    }
    return command.run(
      CommandArguments.parse(args, command.options, command.switches),
      context,
    );
  }

  private renderHelp(): string {
    const usage = [
      ...this.commands.flatMap((command) => command.usage),
      "--help",
    ];
    return [
      `fuchsia v${this.version}`,
      "",
      "Usage:",
      ...usage.map((line) => `  fuchsia ${line}`),
      "",
    ].join("\n");
  }
}

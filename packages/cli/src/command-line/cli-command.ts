import type { CommandArguments } from "./command-arguments";

export interface TextOutput {
  write(text: string): unknown;
}

/** What a command may use from the process that runs it. */
export interface CommandContext {
  readonly projectRoot: string;
  readonly stdout: TextOutput;
  readonly stderr: TextOutput;
}

export const EXIT_SUCCESS = 0;
export const EXIT_FAILURE = 1;

/** One subcommand of `fuchsia`. */
export interface CliCommand {
  /** What selects this command, such as `["--version", "-v"]`. */
  readonly names: readonly string[];
  /** Its lines in the help, without the leading `fuchsia`. */
  readonly usage: readonly string[];
  /** The options it accepts, such as `["--port", "-p"]`. Each takes a value. */
  readonly options: readonly string[];
  /** The options it accepts that take no value, such as `["--json"]`. */
  readonly switches?: readonly string[];
  /** Resolves to the exit code. Throws an error with a message for the user. */
  run(args: CommandArguments, context: CommandContext): Promise<number>;
}

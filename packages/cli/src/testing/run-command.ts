import { CommandArguments } from "../command-line/command-arguments";
import type { CliCommand } from "../command-line/cli-command";

export interface CommandRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs a command in `projectRoot`, and collects what it writes. */
export async function runCommand(
  command: CliCommand,
  args: readonly string[],
  projectRoot: string,
): Promise<CommandRun> {
  let stdout = "";
  let stderr = "";
  const exitCode = await command.run(
    CommandArguments.parse(args, command.options, command.switches),
    {
      projectRoot,
      stdout: { write: (text) => (stdout += text) },
      stderr: { write: (text) => (stderr += text) },
    },
  );
  return { exitCode, stdout, stderr };
}

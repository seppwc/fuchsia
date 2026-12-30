import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CliProcess } from "../../command-line/cli-process";
import type { CommandArguments } from "../../command-line/command-arguments";
import { waitForStopSignal } from "../../command-line/stop-signal";
import { DevRulesCheck } from "./dev-rules-check";
import { DevServer } from "./dev-server";

const NO_CHECK_SWITCH = "--no-check";

export class DevCommand implements CliCommand {
  readonly names = ["dev"];
  readonly usage = [`dev [--port <port>] [${NO_CHECK_SWITCH}]`];
  readonly options = ["--port", "-p"];
  readonly switches = [NO_CHECK_SWITCH];

  constructor(private readonly cliProcess: CliProcess) {}

  /** Resolves when the process gets a signal to stop. */
  async run(
    args: CommandArguments,
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const port = args.port("--port", "-p");
    const server = new DevServer(projectRoot, {
      ...(port !== undefined ? { port } : {}),
      onReload: (changedFile) => {
        stdout.write(`[fuchsia dev] Reloading (${changedFile})...\n`);
      },
    });

    const rulesCheck = args.hasSwitch(NO_CHECK_SWITCH)
      ? null
      : new DevRulesCheck(projectRoot, this.cliProcess, stderr);

    server.start();
    rulesCheck?.start();
    await waitForStopSignal();
    await Promise.all([server.stop(), rulesCheck?.stop()]);
    return EXIT_SUCCESS;
  }
}

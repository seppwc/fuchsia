import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { DevServer } from "./dev-server";

export class DevCommand implements CliCommand {
  readonly names = ["dev"];
  readonly usage = ["dev [--port <port>]"];
  readonly options = ["--port", "-p"];

  /** Resolves when the process gets a signal to stop. */
  async run(
    args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const port = args.port("--port", "-p");
    const server = new DevServer(projectRoot, {
      ...(port !== undefined ? { port } : {}),
      onReload: (changedFile) => {
        stdout.write(`[fuchsia dev] Reloading (${changedFile})...\n`);
      },
    });

    server.start();
    await this.waitForStopSignal();
    await server.stop();
    return EXIT_SUCCESS;
  }

  private waitForStopSignal(): Promise<void> {
    return new Promise((resolvePromise) => {
      process.once("SIGINT", () => resolvePromise());
      process.once("SIGTERM", () => resolvePromise());
    });
  }
}

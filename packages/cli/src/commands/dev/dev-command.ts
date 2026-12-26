import { runDevCommand, type DevHandle } from "./dev";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parsePort } from "../../command-line/options";

function stopOnSignal(handle: DevHandle): Promise<void> {
  return new Promise((resolvePromise) => {
    const shutdown = (): void => {
      void handle.stop().finally(() => {
        resolvePromise();
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
}

export class DevCommand implements CliCommand {
  readonly names = ["dev"];
  readonly usage = ["dev [--port <port>]"];

  async run(
    args: readonly string[],
    { projectRoot }: CommandContext,
  ): Promise<number> {
    const port = parsePort(args);
    const handle = await runDevCommand(
      projectRoot,
      port !== undefined ? { port } : {},
    );
    await stopOnSignal(handle);
    return EXIT_SUCCESS;
  }
}

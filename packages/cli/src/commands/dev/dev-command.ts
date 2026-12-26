import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parsePort } from "../../command-line/options";
import { AppProcess } from "./app-process";
import { watchDirectory } from "./dev-watcher";

const APP_ENTRY = "src/app.ts";

export class DevCommand implements CliCommand {
  readonly names = ["dev"];
  readonly usage = ["dev [--port <port>]"];

  /** Resolves when the process gets a signal to stop. */
  async run(
    args: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const port = parsePort(args);
    const root = resolve(projectRoot);
    const app = new AppProcess(
      this.resolveEntryPath(root),
      root,
      this.createEnv(port),
    );

    app.start();
    const watcher = watchDirectory(join(root, "src"), (changedFile) => {
      app.scheduleRestart(() => {
        stdout.write(`[fuchsia dev] Reloading (${changedFile})...\n`);
      });
    });
    await this.waitForStopSignal();
    watcher.close();
    await app.stop();
    return EXIT_SUCCESS;
  }

  private resolveEntryPath(root: string): string {
    const entryPath = join(root, APP_ENTRY);
    if (!existsSync(entryPath) || !statSync(entryPath).isFile()) {
      throw new Error(`Could not find app entry "${entryPath}".`);
    }
    return entryPath;
  }

  private createEnv(port: number | undefined): NodeJS.ProcessEnv {
    return {
      ...process.env,
      ...(port !== undefined ? { PORT: String(port) } : {}),
    };
  }

  private waitForStopSignal(): Promise<void> {
    return new Promise((resolvePromise) => {
      process.once("SIGINT", () => resolvePromise());
      process.once("SIGTERM", () => resolvePromise());
    });
  }
}

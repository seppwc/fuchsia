import { join, resolve } from "node:path";
import { findAppEntry } from "@fuchsiajs/compiler";
import { AppProcess } from "./app-process";
import { watchDirectory, type DirectoryWatcher } from "../../file-watching/watch-directory";

export interface DevServerOptions {
  /** Passed to the app as the `PORT` environment variable. */
  readonly port?: number;
  /** Called with the changed file, before the app restarts. */
  readonly onReload?: (changedFile: string) => void;
}

/** Runs `src/server.ts` of a project, and restarts it when files in `src/` change. */
export class DevServer {
  private readonly root: string;
  private readonly app: AppProcess;
  private watcher: DirectoryWatcher | null = null;

  constructor(
    projectRoot: string,
    private readonly options: DevServerOptions = {},
  ) {
    this.root = resolve(projectRoot);
    this.app = new AppProcess(
      findAppEntry(this.root),
      this.root,
      this.createEnv(),
    );
  }

  start(): void {
    this.app.start();
    this.watcher = watchDirectory(join(this.root, "src"), (changedFile) => {
      this.app.scheduleRestart(() => this.options.onReload?.(changedFile));
    });
  }

  async stop(): Promise<void> {
    this.watcher?.close();
    await this.app.stop();
  }

  private createEnv(): NodeJS.ProcessEnv {
    const { port } = this.options;
    return {
      ...process.env,
      ...(port !== undefined ? { PORT: String(port) } : {}),
    };
  }
}

import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { AppProcess } from "./app-process";
import { watchDirectory, type DirectoryWatcher } from "./dev-watcher";

const APP_ENTRY = "src/app.ts";

export interface DevServerOptions {
  /** Passed to the app as the `PORT` environment variable. */
  readonly port?: number;
  /** Called with the changed file, before the app restarts. */
  readonly onReload?: (changedFile: string) => void;
}

/** Runs `src/app.ts` of a project, and restarts it when files in `src/` change. */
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
      this.resolveEntryPath(),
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

  private resolveEntryPath(): string {
    const entryPath = join(this.root, APP_ENTRY);
    if (!existsSync(entryPath) || !statSync(entryPath).isFile()) {
      throw new Error(`Could not find app entry "${entryPath}".`);
    }
    return entryPath;
  }

  private createEnv(): NodeJS.ProcessEnv {
    const { port } = this.options;
    return {
      ...process.env,
      ...(port !== undefined ? { PORT: String(port) } : {}),
    };
  }
}

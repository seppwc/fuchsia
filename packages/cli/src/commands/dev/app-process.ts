import { spawn, type ChildProcess } from "node:child_process";
import { findAliasesModule } from "../../import-aliases/enable-aliases";

const DEBOUNCE_MS = 100;
const KILL_TIMEOUT_MS = 2_000;

/** The app that `fuchsia dev` runs, in a process that can be replaced. */
export class AppProcess {
  private child: ChildProcess | null = null;
  private stopped = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private restartPromise: Promise<void> | null = null;
  private pendingRestart = false;

  constructor(
    private readonly entryPath: string,
    private readonly cwd: string,
    private readonly env: NodeJS.ProcessEnv,
  ) {}

  start(): void {
    this.child = spawn(process.execPath, ["--import", findAliasesModule(), this.entryPath], {
      cwd: this.cwd,
      env: this.env,
      stdio: "inherit",
    });
  }

  /** Restarts once for changes that follow each other quickly. */
  scheduleRestart(onRestart: () => void): void {
    if (this.stopped) {
      return;
    }
    this.cancelScheduledRestart();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      onRestart();
      this.restart();
    }, DEBOUNCE_MS);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cancelScheduledRestart();
    await this.restartPromise;
    await this.stopChild();
  }

  private cancelScheduledRestart(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private restart(): void {
    if (this.restartPromise) {
      this.pendingRestart = true;
      return;
    }
    this.restartPromise = this.replaceChild().finally(() => {
      this.restartPromise = null;
    });
  }

  private async replaceChild(): Promise<void> {
    do {
      this.pendingRestart = false;
      await this.stopChild();
      if (this.stopped) {
        return;
      }
      this.start();
    } while (this.pendingRestart);
  }

  private async stopChild(): Promise<void> {
    const { child } = this;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolvePromise) => {
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
      }, KILL_TIMEOUT_MS);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolvePromise();
      });
      child.kill("SIGTERM");
    });
  }
}

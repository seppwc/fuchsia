import type { DirectoryWatcher } from "../../../file-watching/watch-directory";
import { watchCheckedFiles } from "./watch-checked-files";

const DEBOUNCE_MS = 100;

export interface WatchedCheckOptions {
  /** Checks the project once. The signal aborts when the result would be outdated. */
  readonly runCheck: (signal: AbortSignal) => Promise<void>;
  /** Called if `runCheck` rejects, unless it was aborted. */
  readonly onError: (error: unknown) => void;
}

/** Checks a project, and checks it again each time its files change. */
export class WatchedCheck {
  private watcher: DirectoryWatcher | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private currentRun = new AbortController();
  private lastRun: Promise<void> = Promise.resolve();

  constructor(
    private readonly projectRoot: string,
    private readonly options: WatchedCheckOptions,
  ) {}

  start(): void {
    this.watcher = watchCheckedFiles(this.projectRoot, () => this.scheduleRun());
    this.run();
  }

  async stop(): Promise<void> {
    this.watcher?.close();
    clearTimeout(this.debounceTimer);
    this.currentRun.abort();
    await this.lastRun;
  }

  /** Runs once for changes that follow each other quickly. */
  private scheduleRun(): void {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.run(), DEBOUNCE_MS);
  }

  private run(): void {
    this.currentRun.abort();
    this.currentRun = new AbortController();
    const { signal } = this.currentRun;
    this.lastRun = this.lastRun.then(() => this.runUnlessAborted(signal));
  }

  private async runUnlessAborted(signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return;
    }
    try {
      await this.options.runCheck(signal);
    } catch (error) {
      if (!signal.aborted) {
        this.options.onError(error);
      }
    }
  }
}

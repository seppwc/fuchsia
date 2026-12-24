import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { watchDirectory } from "./dev-watcher";

export interface DevCommandOptions {
  readonly entry?: string;
  readonly port?: number;
  readonly debounceMs?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface DevHandle {
  readonly entryPath: string;
  stop(): Promise<void>;
}

const DEFAULT_DEBOUNCE_MS = 100;
const KILL_TIMEOUT_MS = 2_000;

function resolveEntryPath(projectRoot: string, explicitEntry?: string): string {
  const candidates = explicitEntry
    ? [resolve(projectRoot, explicitEntry)]
    : [join(projectRoot, "src/app.ts"), join(projectRoot, "app.ts")];

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }

  throw new Error(
    `Could not find app entry (${candidates.join(", ")}) in "${projectRoot}".`,
  );
}

function stopChildProcess(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }

  return new Promise((resolvePromise) => {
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

export async function runDevCommand(
  projectRoot: string,
  options: DevCommandOptions = {},
): Promise<DevHandle> {
  const root = resolve(projectRoot);
  const entryPath = resolveEntryPath(root, options.entry);
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    ...options.env,
    ...(options.port !== undefined ? { PORT: String(options.port) } : {}),
  };

  let currentChild: ChildProcess | null = null;
  let stopped = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let restartPromise: Promise<void> | null = null;
  let pendingRestart = false;

  const spawnApp = (): ChildProcess =>
    spawn(process.execPath, [entryPath], {
      cwd: root,
      env: childEnv,
      stdio: "inherit",
    });

  const performRestart = async (): Promise<void> => {
    do {
      pendingRestart = false;
      await stopChildProcess(currentChild);
      if (stopped) {
        currentChild = null;
        return;
      }
      currentChild = spawnApp();
    } while (pendingRestart && !stopped);
  };

  const scheduleRestart = (changedFile: string): void => {
    if (stopped) {
      return;
    }

    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (stopped) {
        return;
      }

      process.stdout.write(`[fuchsia dev] Reloading (${changedFile})...\n`);
      if (restartPromise) {
        pendingRestart = true;
        return;
      }

      restartPromise = performRestart().finally(() => {
        restartPromise = null;
      });
    }, debounceMs);
  };

  currentChild = spawnApp();

  const srcDir = join(root, "src");
  const watchDir = existsSync(srcDir) && statSync(srcDir).isDirectory() ? srcDir : root;
  const watcher = watchDirectory(watchDir, (filename) => {
    scheduleRestart(filename);
  });

  return {
    entryPath,
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }
      stopped = true;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      watcher.close();
      if (restartPromise) {
        await restartPromise;
      }
      await stopChildProcess(currentChild);
      currentChild = null;
    },
  };
}

import { readdirSync, statSync, watch, type FSWatcher } from "node:fs";
import { extname, join, relative } from "node:path";

export interface DirectoryWatcher {
  close(): void;
}

const POLL_INTERVAL_MS = 150;
const WATCHED_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".html", ".css"]);
const IGNORED_SEGMENTS = new Set(["node_modules", "dist", "build", ".git"]);

function shouldReloadForFile(filename: string | null): boolean {
  if (!filename) {
    return false;
  }

  const segments = filename.split(/[/\\]/);
  if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) {
    return false;
  }

  return WATCHED_EXTENSIONS.has(extname(filename));
}

function collectWatchedMtimes(rootDir: string, currentDir: string, mtimes: Map<string, number>): void {
  const entries = readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_SEGMENTS.has(entry.name)) {
      continue;
    }
    const fullPath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectWatchedMtimes(rootDir, fullPath, mtimes);
    } else if (entry.isFile() && WATCHED_EXTENSIONS.has(extname(entry.name))) {
      try {
        mtimes.set(relative(rootDir, fullPath), statSync(fullPath).mtimeMs);
      } catch {
        // File may have been removed between readdir and stat.
      }
    }
  }
}

function startPollingWatcher(
  watchDir: string,
  onFileChange: (filename: string) => void,
): DirectoryWatcher {
  let previous = new Map<string, number>();
  collectWatchedMtimes(watchDir, watchDir, previous);

  const timer = setInterval(() => {
    const next = new Map<string, number>();
    collectWatchedMtimes(watchDir, watchDir, next);

    for (const [file, mtime] of next) {
      if (previous.get(file) !== mtime) {
        previous = next;
        onFileChange(file);
        return;
      }
    }
    for (const file of previous.keys()) {
      if (!next.has(file)) {
        previous = next;
        onFileChange(file);
        return;
      }
    }
  }, POLL_INTERVAL_MS);

  return {
    close(): void {
      clearInterval(timer);
    },
  };
}

export function watchDirectory(
  watchDir: string,
  onFileChange: (filename: string) => void,
): DirectoryWatcher {
  let activeCloser: DirectoryWatcher | null = null;
  let closed = false;

  const fallbackToPolling = (): void => {
    if (closed) {
      return;
    }
    activeCloser?.close();
    activeCloser = startPollingWatcher(watchDir, onFileChange);
  };

  try {
    const watcher: FSWatcher = watch(watchDir, { recursive: true }, (_eventType, filename) => {
      if (shouldReloadForFile(filename)) {
        onFileChange(filename ?? "unknown");
      }
    });
    watcher.on("error", () => {
      fallbackToPolling();
    });
    activeCloser = watcher;
  } catch {
    fallbackToPolling();
  }

  return {
    close(): void {
      closed = true;
      activeCloser?.close();
    },
  };
}

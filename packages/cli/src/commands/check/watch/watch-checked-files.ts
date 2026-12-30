import { existsSync, unwatchFile, watchFile, type Stats } from "node:fs";
import { join } from "node:path";
import { watchDirectory, type DirectoryWatcher } from "../../../file-watching/watch-directory";

const CHECKED_FOLDERS = ["src", "rules"];
const CONFIG_FILES = ["fuchsia.config.json", "tsconfig.json"];
const POLL_INTERVAL_MS = 150;

/** Polls one path, which does not have to exist yet. */
function watchPath(
  path: string,
  hasChanged: (current: Stats, previous: Stats) => boolean,
  onChange: () => void,
): DirectoryWatcher {
  const listener = (current: Stats, previous: Stats): void => {
    // Node.js also calls this once for a path that does not exist.
    if (hasChanged(current, previous)) {
      onChange();
    }
  };
  watchFile(path, { interval: POLL_INTERVAL_MS }, listener);
  return { close: () => unwatchFile(path, listener) };
}

function watchConfigFile(path: string, onChange: () => void): DirectoryWatcher {
  return watchPath(
    path,
    (current, previous) => current.mtimeMs !== previous.mtimeMs || current.ino !== previous.ino,
    onChange,
  );
}

/** Also notices when the folder is created, deleted, or replaced. */
function watchFolder(path: string, onChange: () => void): DirectoryWatcher {
  const openContents = () => (existsSync(path) ? watchDirectory(path, onChange) : null);
  let contents = openContents();
  const folder = watchPath(
    path,
    (current, previous) => current.ino !== previous.ino,
    () => {
      contents?.close();
      contents = openContents();
      onChange();
    },
  );
  return {
    close(): void {
      folder.close();
      contents?.close();
    },
  };
}

/** Watches what the rules and the examples of a project depend on. */
export function watchCheckedFiles(projectRoot: string, onChange: () => void): DirectoryWatcher {
  const watchers = [
    ...CHECKED_FOLDERS.map((folder) => watchFolder(join(projectRoot, folder), onChange)),
    ...CONFIG_FILES.map((file) => watchConfigFile(join(projectRoot, file), onChange)),
  ];
  return { close: () => watchers.forEach((watcher) => watcher.close()) };
}

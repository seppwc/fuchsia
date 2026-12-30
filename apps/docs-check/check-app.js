import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const CLI_DIST = dirname(createRequire(import.meta.url).resolve("@fuchsiajs/cli"));
export const CLI = join(CLI_DIST, "../bin/fuchsia.mjs");

/** Runs `fuchsia check --json` in its own process, because Vitest cannot resolve import aliases. */
export function checkApp(appDir) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [CLI, "check", "--json"], { cwd: appDir }, (error, stdout, stderr) => {
      // A failed check also exits with an error, but still prints its result.
      if (stdout === "") reject(new Error(`fuchsia check printed no result:\n${stderr}`, { cause: error }));
      else resolve(JSON.parse(stdout));
    });
  });
}

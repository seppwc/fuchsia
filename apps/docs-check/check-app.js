import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const CLI_DIST = dirname(createRequire(import.meta.url).resolve("@onacea/cli"));
export const CLI = join(CLI_DIST, "../bin/onacea.mjs");

/** Runs `onacea check --json` in its own process, because Vitest cannot resolve import aliases. */
export function checkApp(appDir) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [CLI, "check", "--json"], { cwd: appDir }, (error, stdout, stderr) => {
      // A failed check also exits with an error, but still prints its result.
      if (stdout === "") reject(new Error(`onacea check printed no result:\n${stderr}`, { cause: error }));
      else resolve(JSON.parse(stdout));
    });
  });
}

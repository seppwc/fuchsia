import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A path for a new SQLite file. Call `remove()` when the app has stopped. */
export function createDatabaseFile() {
  const directory = mkdtempSync(join(tmpdir(), "support-desk-"));
  return {
    path: join(directory, "tickets.db"),
    remove: () => rmSync(directory, { recursive: true, force: true }),
  };
}

/** Runs `entry` on a free port, and waits until it prints its URL. */
export async function startApp(appDir, databaseFile, entry = "src/server.ts") {
  // Node.js 22.6 needs the flag for node:sqlite. Later versions ignore it.
  const flags = ["--experimental-sqlite", "--import", "@fuchsiajs/cli/aliases"];
  const child = spawn(process.execPath, [...flags, entry], {
    cwd: appDir,
    env: { ...process.env, PORT: "0", DATABASE_FILE: databaseFile },
  });
  const exited = once(child, "exit");

  let output = "";
  const url = await new Promise((resolve, reject) => {
    const collect = (chunk) => {
      output += chunk;
      const address = output.match(/(http:\/\/\S+)\n/);
      if (address) resolve(new URL(address[1]).origin);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", reject);
    child.on("exit", () => reject(new Error(`The app stopped:\n${output}`)));
  });

  return {
    url,
    output: () => output,
    async stop() {
      child.kill();
      await exited;
    },
  };
}

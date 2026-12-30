import { spawn } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 120_000;

/**
 * Runs `fuchsia` commands in a new process each time. Node keeps the modules it
 * has imported, so one process would not see later changes to the project.
 */
export class CliProcess {
  constructor(
    private readonly binPath: string,
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  /**
   * Resolves to what the command prints, also if it exits with a failure.
   * Rejects with its error message if it prints nothing. The signal stops it.
   */
  run(args: readonly string[], projectRoot: string, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [...process.execArgv, this.binPath, ...args],
        { cwd: projectRoot, stdio: ["ignore", "pipe", "pipe"], signal, killSignal: "SIGKILL" },
      );
      let stdout = "";
      let stderr = "";
      let hasTimedOut = false;
      child.stdout.setEncoding("utf8").on("data", (text) => (stdout += text));
      child.stderr.setEncoding("utf8").on("data", (text) => (stderr += text));

      const timer = setTimeout(() => {
        hasTimedOut = true;
        child.kill("SIGKILL");
      }, this.timeoutMs);
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (exitCode) => {
        clearTimeout(timer);
        const command = `fuchsia ${args.join(" ")}`;
        if (hasTimedOut) {
          reject(
            new Error(`"${command}" did not finish in ${this.timeoutMs} ms.`),
          );
          return;
        }
        if (stdout === "") {
          const reason = stderr.trim() || `exited with status ${exitCode}`;
          reject(new Error(`"${command}" failed: ${reason}`));
          return;
        }
        resolve(stdout);
      });
    });
  }

  /**
   * Lets the command print to the output of this process, without a time limit.
   * Resolves when it exits, also with a failure. The signal stops it.
   */
  runAttached(args: readonly string[], projectRoot: string, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [...process.execArgv, this.binPath, ...args], {
        cwd: projectRoot,
        stdio: ["ignore", "inherit", "inherit"],
        signal,
        killSignal: "SIGKILL",
      });
      child.once("error", reject);
      child.once("close", () => resolve());
    });
  }
}

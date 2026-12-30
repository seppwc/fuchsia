import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const MINIMAL_APP_FIXTURE = join(CLI_PACKAGE_ROOT, "test/fixtures/minimal-app");
const BIN_PATH = join(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const NODE_TYPES = resolve(CLI_PACKAGE_ROOT, "../../node_modules/@types/node");
const OUTPUT_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 20;

/** Copies the minimal app to a new temporary folder. */
export function createMinimalApp(): string {
  const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-session-test-"));
  cpSync(MINIMAL_APP_FIXTURE, projectDir, { recursive: true });
  mkdirSync(join(projectDir, "node_modules/@types"), { recursive: true });
  symlinkSync(CORE_PACKAGE_ROOT, join(projectDir, "node_modules/fuchsiajs"), "dir");
  symlinkSync(NODE_TYPES, join(projectDir, "node_modules/@types/node"), "dir");
  return projectDir;
}

/** A `fuchsia` command that keeps running, such as `fuchsia dev`. */
export class CliSession {
  /** Everything that the command printed, to both outputs. */
  output = "";
  private readPosition = 0;
  private readonly child: ChildProcess;

  constructor(projectDir: string, args: readonly string[]) {
    this.child = spawn(process.execPath, [BIN_PATH, ...args], {
      cwd: projectDir,
      env: { ...process.env, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child.stdout?.setEncoding("utf8").on("data", (text) => (this.output += text));
    this.child.stderr?.setEncoding("utf8").on("data", (text) => (this.output += text));
  }

  /** Resolves to what was printed since the last call, up to and including `text`. */
  async readUntil(text: string): Promise<string> {
    const deadline = Date.now() + OUTPUT_TIMEOUT_MS;
    while (!this.output.includes(text, this.readPosition)) {
      if (Date.now() > deadline || this.child.exitCode !== null) {
        throw new Error(`The command did not print "${text}". It printed:\n${this.output}`);
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, POLL_INTERVAL_MS));
    }
    const start = this.readPosition;
    this.readPosition = this.output.indexOf(text, start) + text.length;
    return this.output.slice(start, this.readPosition);
  }

  /** Resolves to the exit code, or to `null` if the command was killed. */
  stop(): Promise<number | null> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) {
      return Promise.resolve(this.child.exitCode);
    }
    return new Promise((resolvePromise) => {
      this.child.once("exit", resolvePromise);
      this.child.kill("SIGTERM");
    });
  }
}

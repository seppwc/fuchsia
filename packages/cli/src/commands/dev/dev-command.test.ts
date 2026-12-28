import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../../..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const BIN_PATH = resolve(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const MINIMAL_APP_FIXTURE = resolve(
  CLI_PACKAGE_ROOT,
  "test/fixtures/minimal-app",
);

describe("fuchsia dev and minimal-app fixture", () => {
  const tempDirs: string[] = [];
  const activeProcesses: ChildProcess[] = [];

  afterEach(async () => {
    for (const child of activeProcesses.splice(0)) {
      await terminateProcess(child);
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes fuchsia check against minimal-app fixture", () => {
    const result = spawnSync(process.execPath, [BIN_PATH, "check"], {
      cwd: MINIMAL_APP_FIXTURE,
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("1/1 examples passed");
  });

  it("starts src/server.ts of an app that has one", async () => {
    const projectDir = createTempProjectFromFixture(tempDirs);
    writeFileSync(
      join(projectDir, "src/app.ts"),
      `import { app } from "fuchsiajs";
export const application = app({ contexts: new URL("./contexts", import.meta.url) });`,
    );
    writeFileSync(
      join(projectDir, "src/server.ts"),
      `import { serve } from "fuchsiajs";
import { application } from "./app.ts";
const server = await serve(application, { port: Number(process.env.PORT) });
console.log(\`Listening on \${server.url}\`);`,
    );
    const child = spawn(process.execPath, [BIN_PATH, "dev"], {
      cwd: projectDir,
      env: { ...process.env, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    activeProcesses.push(child);

    const url = await waitForNextListeningUrl(child);
    const response = await callRpc(url, "greeting.sayHello", { name: "Ada" });

    expect(response).toEqual({ ok: true, data: { greeting: "Hello, Ada" } });
  });

  it("starts scaffolded TS app via fuchsia dev and reloads on file change", async () => {
    const projectDir = createTempProjectFromFixture(tempDirs);
    const child = spawn(process.execPath, [BIN_PATH, "dev"], {
      cwd: projectDir,
      env: { ...process.env, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    activeProcesses.push(child);

    const firstUrl = await waitForNextListeningUrl(child);
    const firstResponse = await callRpc(firstUrl, "greeting.sayHello", {
      name: "Fuchsia",
    });

    expect(firstResponse).toEqual({
      ok: true,
      data: { greeting: "Hello, Fuchsia" },
    });

    const opPath = join(
      projectDir,
      "src/contexts/greeting/operations/say-hello.op.ts",
    );
    const updatedSource = readFileSync(opPath, "utf8").replace(
      "`Hello, ${input.name}`",
      "`Hi, ${input.name}!`",
    );
    writeFileSync(opPath, updatedSource, "utf8");

    const reloadedUrl = await waitForNextListeningUrl(child);
    const reloadedResponse = await callRpc(reloadedUrl, "greeting.sayHello", {
      name: "Fuchsia",
    });

    expect(reloadedResponse).toEqual({
      ok: true,
      data: { greeting: "Hi, Fuchsia!" },
    });
  }, 15_000);

  function createTempProjectFromFixture(dirs: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "fuchsia-dev-test-"));
    dirs.push(dir);
    cpSync(MINIMAL_APP_FIXTURE, dir, { recursive: true });
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(CORE_PACKAGE_ROOT, join(dir, "node_modules/fuchsiajs"), "dir");
    return dir;
  }
});

async function callRpc(
  baseUrl: string,
  operation: string,
  input: Record<string, string>,
): Promise<unknown> {
  const query = new URLSearchParams(input);
  const response = await fetch(`${baseUrl}/rpc/${operation}?${query}`);
  return response.json();
}

function waitForNextListeningUrl(child: ChildProcess): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    let stdoutBuffer = "";
    let stderrBuffer = "";

    const timeout = setTimeout(() => {
      cleanup();
      rejectPromise(
        new Error(
          `Timed out waiting for Listening URL.\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`,
        ),
      );
    }, 10_000);

    const onStdout = (chunk: Buffer): void => {
      stdoutBuffer += chunk.toString("utf8");
      const match = stdoutBuffer.match(/Listening on (http:\/\/[^\s]+)/);
      if (match?.[1]) {
        cleanup();
        resolvePromise(match[1]);
      }
    };

    const onStderr = (chunk: Buffer): void => {
      stderrBuffer += chunk.toString("utf8");
    };

    const onExit = (code: number | null): void => {
      cleanup();
      rejectPromise(
        new Error(
          `Process exited prematurely with code ${code}.\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`,
        ),
      );
    };

    function cleanup(): void {
      clearTimeout(timeout);
      child.stdout?.off("data", onStdout);
      child.stderr?.off("data", onStderr);
      child.off("exit", onExit);
    }

    child.stdout?.on("data", onStdout);
    child.stderr?.on("data", onStderr);
    child.once("exit", onExit);
  });
}

function terminateProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, 2_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolvePromise();
    });
    child.kill("SIGTERM");
  });
}

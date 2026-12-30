import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderApp } from "../commands/new/templates/app-template";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const BIN_PATH = join(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const GREETING = 'export const greeting = "Hello";\n';

describe("import aliases in a new app", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lets fuchsia check run examples that import with an alias", () => {
    const result = runCli("check", createApp());

    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("3/3 examples passed");
  });

  it("lets fuchsia openapi describe operations that import with an alias", () => {
    const result = runCli("openapi", createApp());

    expect(result.stdout).toContain("/rpc/greeting.sayHello");
  });

  it("lets fuchsia dev start an app that imports with an alias", async () => {
    const child = spawn(process.execPath, [BIN_PATH, "dev"], {
      cwd: createApp({ "src/server.ts": 'import "~/started.ts";' }),
    });

    const [output] = (await once(child.stdout, "data")) as [Buffer];
    child.kill();
    await once(child, "exit");

    expect(output.toString()).toContain("Hello");
  });

  it("lets node run a file that imports with an alias", () => {
    const result = spawnSync(
      process.execPath,
      ["--import", "@fuchsiajs/cli/aliases", "src/started.ts"],
      { cwd: createApp(), encoding: "utf8" },
    );

    expect(result.stdout).toBe("Hello\n");
  });

  it("lets node import a context by its name", () => {
    const appDir = createApp({
      "src/contexts/greeting/index.ts": 'export const Greeting = "Hello from the context";',
      "src/started.ts": 'import { Greeting } from "@/greeting";\nconsole.log(Greeting);',
    });

    const result = spawnSync(
      process.execPath,
      ["--import", "@fuchsiajs/cli/aliases", "src/started.ts"],
      { cwd: appDir, encoding: "utf8" },
    );

    expect(result.stdout).toBe("Hello from the context\n");
  });

  function runCli(command: string, cwd: string) {
    return spawnSync(process.execPath, [BIN_PATH, command], { cwd, encoding: "utf8" });
  }

  function createApp(changedFiles: Record<string, string> = {}): string {
    const appDir = mkdtempSync(join(tmpdir(), "fuchsia-aliases-"));
    tempDirs.push(appDir);
    const appFiles = Object.fromEntries(renderApp("greeter").map(({ path, content }) => [path, content]));
    const operation = "src/contexts/greeting/operations/say-hello.op.ts";
    const files: Record<string, string> = {
      ...appFiles,
      "src/contexts/greeting/domain/greeting.ts": GREETING,
      "src/started.ts": 'import { greeting } from "@/greeting/domain/greeting.ts";\nconsole.log(greeting);\n',
      [operation]: `import { greeting } from "@/greeting/domain/greeting.ts";\n${appFiles[operation]!.replace('greeting: "Hello" })', "greeting })")}`,
      ...changedFiles,
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(appDir, path)), { recursive: true });
      writeFileSync(join(appDir, path), content);
    }
    mkdirSync(join(appDir, "node_modules/@fuchsiajs"), { recursive: true });
    mkdirSync(join(appDir, "node_modules/@types"), { recursive: true });
    symlinkSync(CORE_PACKAGE_ROOT, join(appDir, "node_modules/fuchsiajs"), "dir");
    symlinkSync(CLI_PACKAGE_ROOT, join(appDir, "node_modules/@fuchsiajs/cli"), "dir");
    symlinkSync(
      resolve(CLI_PACKAGE_ROOT, "../../node_modules/@types/node"),
      join(appDir, "node_modules/@types/node"),
      "dir",
    );
    return appDir;
  }
});

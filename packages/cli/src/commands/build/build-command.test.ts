import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCommand } from "../../testing/run-command";
import { BuildCommand } from "./build-command";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../../..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const BIN_PATH = resolve(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const MINIMAL_APP_FIXTURE = resolve(
  CLI_PACKAGE_ROOT,
  "test/fixtures/minimal-app",
);

describe("fuchsia build", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("emits runnable dist/ output", async () => {
    const projectDir = createTempProject(tempDirs);

    const { exitCode } = await runCommand(new BuildCommand(), [], projectDir);

    expect(exitCode).toBe(0);
    expect(existsSync(join(projectDir, "dist/server.js"))).toBe(true);
    expect(
      existsSync(
        join(projectDir, "dist/contexts/greeting/operations/say-hello.op.js"),
      ),
    ).toBe(true);
  });

  it("runs fuchsia build CLI subcommand", () => {
    const projectDir = createTempProject(tempDirs);

    const cliResult = spawnSync(process.execPath, [BIN_PATH, "build"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    expect(cliResult.stderr).toBe("");
    expect(cliResult.status).toBe(0);
    expect(cliResult.stdout).toContain("Built ");
    expect(existsSync(join(projectDir, "dist/server.js"))).toBe(true);
  });

  it("supports --out <dir> on fuchsia build CLI subcommand", () => {
    const projectDir = createTempProject(tempDirs);

    const cliResult = spawnSync(
      process.execPath,
      [BIN_PATH, "build", "--out", "custom-out"],
      {
        cwd: projectDir,
        encoding: "utf8",
      },
    );

    expect(cliResult.stderr).toBe("");
    expect(cliResult.status).toBe(0);
    expect(cliResult.stdout).toContain("custom-out");
    expect(existsSync(join(projectDir, "custom-out/server.js"))).toBe(true);
  });

  it("builds one context as a package with --context, and names its entry", () => {
    const projectDir = createTempProject(tempDirs);
    writeFileSync(
      join(projectDir, "src/contexts/greeting/package.ts"),
      'export const greeting = { context: new URL(".", import.meta.url) };\n',
    );

    const cliResult = spawnSync(
      process.execPath,
      [BIN_PATH, "build", "--context", "greeting", "--out", "package"],
      { cwd: projectDir, encoding: "utf8" },
    );

    expect(cliResult.stderr).toBe("");
    expect(cliResult.stdout).toContain('"./package/contexts/greeting/package.js"');
    expect(existsSync(join(projectDir, "package/contexts/greeting/package.d.ts"))).toBe(true);
  });

  it("requires a name after --context", () => {
    const cliResult = spawnSync(process.execPath, [BIN_PATH, "build", "--context"], {
      cwd: createTempProject(tempDirs),
      encoding: "utf8",
    });

    expect(cliResult.stderr).toContain('Missing name after "--context".');
  });

  function createTempProject(dirs: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "fuchsia-build-test-"));
    dirs.push(dir);
    cpSync(MINIMAL_APP_FIXTURE, dir, { recursive: true });
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(CORE_PACKAGE_ROOT, join(dir, "node_modules/fuchsiajs"), "dir");
    return dir;
  }
});

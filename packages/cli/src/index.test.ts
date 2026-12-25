import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CONTEXT_FOLDERS } from "fuchsiajs";
import { afterEach, describe, expect, it } from "vitest";
import { CLI_VERSION } from "./index";

const CLI_PACKAGE_ROOT = resolve(__dirname, "..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const BIN_PATH = resolve(CLI_PACKAGE_ROOT, "dist/bin.mjs");

describe("@fuchsiajs/cli", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports the version from package.json", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(CLI_PACKAGE_ROOT, "package.json"), "utf8"),
    ) as { version: string };

    expect(CLI_VERSION).toBe(manifest.version);
  });

  it("builds dist/bin.mjs executable", () => {
    const content = readFileSync(BIN_PATH, "utf8");
    const output = execFileSync(process.execPath, [BIN_PATH, "--version"], {
      encoding: "utf8",
    });

    expect(content.startsWith("#!/usr/bin/env node")).toBe(true);
    expect(output.trim()).toBe(CLI_VERSION);
  });

  it("scaffolds a context directory matching ContextLayout", () => {
    const projectDir = createTempDir(tempDirs);

    execFileSync(process.execPath, [BIN_PATH, "new", "context", "ordering"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    const contextRoot = join(projectDir, "src/contexts/ordering");
    expect(statSync(join(contextRoot, "events.ts")).isFile()).toBe(true);
    for (const folder of CONTEXT_FOLDERS) {
      expect(statSync(join(contextRoot, folder)).isDirectory()).toBe(true);
    }
  });

  it("scaffolds a command operation file with fuchsia new command", () => {
    const projectDir = createTempDir(tempDirs);

    execFileSync(process.execPath, [BIN_PATH, "new", "command", "ordering/place-order"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    const commandSource = readFileSync(
      join(projectDir, "src/contexts/ordering/operations/place-order.op.ts"),
      "utf8",
    );
    expect(commandSource).toContain("command({");
  });

  it("scaffolds a query operation file with fuchsia new query", () => {
    const projectDir = createTempDir(tempDirs);

    execFileSync(process.execPath, [BIN_PATH, "new", "query", "ordering/get-order"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    const querySource = readFileSync(
      join(projectDir, "src/contexts/ordering/operations/get-order.op.ts"),
      "utf8",
    );
    expect(querySource).toContain("query({");
  });

  it("runs compiler checkProject and core runExamples in check command", () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    execFileSync(process.execPath, [BIN_PATH, "new", "command", "ordering/place-order"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    const result = spawnSync(process.execPath, [BIN_PATH, "check"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("1/1 examples passed");
  });

  it("exits non-zero in check command when checkProject reports diagnostics", () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    execFileSync(process.execPath, [BIN_PATH, "new", "context", "ordering"], {
      cwd: projectDir,
      encoding: "utf8",
    });
    writeFileSync(
      join(projectDir, "src/contexts/ordering/ports/order-repo.ts"),
      "export type OrderRepo = { find(id: string): Promise<null> };\n",
      "utf8",
    );
    writeFileSync(
      join(projectDir, "src/contexts/ordering/domain/bad.ts"),
      'import type { OrderRepo } from "../ports/order-repo";\nexport type Bad = OrderRepo;\n',
      "utf8",
    );

    const result = spawnSync(process.execPath, [BIN_PATH, "check"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("context-boundary");
  });

  it("exits non-zero in check command when runExamples fails", () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    mkdirSync(join(projectDir, "src/contexts/ordering/operations"), { recursive: true });
    writeFileSync(
      join(projectDir, "src/contexts/ordering/operations/failing.op.ts"),
      [
        'import { query, t } from "fuchsiajs";',
        "export default query({",
        '  access: "public",',
        "  input: t.object({}),",
        "  output: t.object({ ok: t.boolean() }),",
        "  errors: {},",
        "  uses: {},",
        "  async run({ ok }) {",
        "    return ok({ ok: true });",
        "  },",
        "  examples: [",
        '    { name: "mismatch", input: {}, expect: { output: { ok: false } } },',
        "  ],",
        "});",
        "",
      ].join("\n"),
      "utf8",
    );

    const result = spawnSync(process.execPath, [BIN_PATH, "check"], {
      cwd: projectDir,
      encoding: "utf8",
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("mismatch");
  });

  function createTempDir(dirs: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), "fuchsia-cli-test-"));
    dirs.push(dir);
    return dir;
  }

  function createProjectWithCoreLink(dirs: string[]): string {
    const dir = createTempDir(dirs);
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(CORE_PACKAGE_ROOT, join(dir, "node_modules/fuchsiajs"), "dir");
    return dir;
  }
});

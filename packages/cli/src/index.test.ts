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
import { dirname, join, resolve } from "node:path";
import { CONTEXT_FOLDERS } from "fuchsiajs";
import { afterEach, describe, expect, it } from "vitest";
import { CLI_VERSION, runCheckCommand, runNewCommand } from "./index";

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

  it.each([
    ["aggregate", ["domain/order.ts", "ports/order-repository.ts"]],
    ["port", ["ports/order.ts"]],
    ["guard", ["access/order.ts"]],
    ["command", ["operations/order.op.ts"]],
    ["query", ["operations/order.op.ts"]],
    ["page", ["pages/order.page.ts", "pages/order.html"]],
    ["policy", ["policies/order.policy.ts"]],
  ])("scaffolds a %s in its layer", (kind, paths) => {
    const projectDir = createTempDir(tempDirs);

    const { createdFiles } = runNewCommand([kind, "ordering/order"], projectDir);

    expect(createdFiles).toEqual(paths.map((path) => join("src/contexts/ordering", path)));
  });

  it("does not overwrite an existing file", () => {
    const projectDir = createTempDir(tempDirs);
    runNewCommand(["port", "ordering/orders"], projectDir);

    expect(() => runNewCommand(["port", "ordering/orders"], projectDir)).toThrow(
      "already exists",
    );
  });

  it.each([
    [["command", "ordering", "place-order"], /Usage: fuchsia new command <context>\/<name>/],
    [["command", "ordering"], /Invalid command name/],
    [["command", "ordering/PlaceOrder"], /Invalid command name/],
    [["command", "ordering/delete"], /"delete" cannot be an export name/],
    [["service", "ordering/pricing"], /Expected one of: app, context, aggregate/],
  ])("rejects fuchsia new %j", (args, message) => {
    expect(() => runNewCommand(args, createTempDir(tempDirs))).toThrow(message);
  });

  it("scaffolds an app that passes check", async () => {
    const parentDir = createTempDir(tempDirs);

    runNewCommand(["app", "hello-desk"], parentDir);
    const appDir = join(parentDir, "hello-desk");
    linkPackage(appDir, "fuchsiajs", CORE_PACKAGE_ROOT);
    linkPackage(appDir, "@types/node", join(CLI_PACKAGE_ROOT, "../../node_modules/@types/node"));
    const result = await runCheckCommand(appDir);

    expect(result.diagnostics).toEqual([]);
    expect(result.examples).toMatchObject({ ok: true, passed: 2 });
  });

  it("does not scaffold an app in a directory that has files", () => {
    const parentDir = createTempDir(tempDirs);
    mkdirSync(join(parentDir, "hello-desk"));
    writeFileSync(join(parentDir, "hello-desk/notes.txt"), "keep", "utf8");

    expect(() => runNewCommand(["app", "hello-desk"], parentDir)).toThrow("is not empty");
  });

  it("writes a guide for coding agents that names every folder", () => {
    const projectDir = createTempDir(tempDirs);

    runNewCommand(["agents"], projectDir);

    const guide = readFileSync(join(projectDir, "AGENTS.md"), "utf8");
    expect(CONTEXT_FOLDERS.filter((folder) => !guide.includes(`\`${folder}/`))).toEqual([]);
  });

  it("fails check on a scaffolded command and page until access is chosen", async () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    const createdFiles = [
      ...runNewCommand(["command", "ordering/place-order"], projectDir).createdFiles,
      ...runNewCommand(["page", "ordering/order-list"], projectDir).createdFiles,
    ];
    runNewCommand(["aggregate", "ordering/order"], projectDir);
    runNewCommand(["port", "ordering/order-lookup"], projectDir);

    const undecided = await runCheckCommand(projectDir);
    for (const file of createdFiles.filter((path) => path.endsWith(".ts"))) {
      const source = readFileSync(join(projectDir, file), "utf8");
      writeFileSync(
        join(projectDir, file),
        source.replace(/\/\/ Required: add access.*/, 'access: "public",'),
      );
    }
    const decided = await runCheckCommand(projectDir);

    const ruleMessages = undecided.diagnostics
      .filter(({ rule }) => rule === "operation-rules")
      .map(({ message }) => message);
    expect(ruleMessages).toEqual([
      "command() is missing the required 'access' property.",
      "page() is missing the required 'access' property.",
    ]);
    expect(decided.diagnostics).toEqual([]);
    expect(decided.examples).toMatchObject({ ok: true, passed: 2 });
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
        "export const failing = query({",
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

  function linkPackage(projectDir: string, name: string, target: string): void {
    const link = join(projectDir, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link, "dir");
  }

  function createProjectWithCoreLink(dirs: string[]): string {
    const dir = createTempDir(dirs);
    linkPackage(dir, "fuchsiajs", CORE_PACKAGE_ROOT);
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          allowImportingTsExtensions: true,
        },
        include: ["src"],
      }),
      "utf8",
    );
    return dir;
  }
});

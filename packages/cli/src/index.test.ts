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
import { CONTEXT_FOLDERS } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { CliProcess } from "./command-line/cli-process";
import { CheckCommand } from "./commands/check/check-command";
import { NewCommand } from "./commands/new/new-command";
import { CLI_VERSION } from "./index";
import { runCommand, type CommandRun } from "./testing/run-command";

const CLI_PACKAGE_ROOT = resolve(__dirname, "..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const BIN_PATH = resolve(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const CLI_PROCESS = new CliProcess(BIN_PATH);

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
    ["entity", ["domain/order.ts"]],
    ["factory", ["domain/order-factory.ts"]],
    ["strategy", ["domain/order.ts"]],
    ["port", ["ports/order.ts"]],
    ["guard", ["access/order.ts"]],
    ["command", ["operations/order.op.ts"]],
    ["query", ["operations/order.op.ts"]],
    ["page", ["pages/order.page.ts", "pages/order.html"]],
    ["subscriber", ["subscribers/order.subscriber.ts"]],
    ["saga", ["sagas/order/order.saga.ts", "sagas/order/order.state.ts"]],
  ])("scaffolds a %s in its layer", async (kind, paths) => {
    const projectDir = createTempDir(tempDirs);

    const { stdout } = await runNew([kind, "ordering/order"], projectDir);

    expect(stdout).toBe(
      paths.map((path) => `created ${join("src/contexts/ordering", path)}\n`).join(""),
    );
  });

  it.each([
    ["aggregate", ["domain/pricing/discount.ts", "ports/pricing/discount-repository.ts"]],
    ["entity", ["domain/pricing/discount.ts"]],
    ["factory", ["domain/pricing/discount-factory.ts"]],
    ["strategy", ["domain/pricing/discount.ts"]],
    ["port", ["ports/pricing/discount.ts"]],
    ["guard", ["access/pricing/discount.ts"]],
  ])("scaffolds a %s in a subfolder of its layer", async (kind, paths) => {
    const projectDir = createTempDir(tempDirs);

    const { stdout } = await runNew([kind, "ordering/pricing/discount"], projectDir);

    expect(stdout).toBe(
      paths.map((path) => `created ${join("src/contexts/ordering", path)}\n`).join(""),
    );
  });

  it("scaffolds an aggregate and its factory in a subfolder that pass check", async () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    await runNew(["aggregate", "ordering/pricing/discount"], projectDir);
    await runNew(["factory", "ordering/pricing/discount"], projectDir);

    const { exitCode, stderr } = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
  });

  it("scaffolds a saga and a step that fail check until they are completed", async () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    await runNew(["saga", "ordering/fulfil-order"], projectDir);

    const { stdout: created } = await runNew(
      ["step", "ordering/fulfil-order/reserve-stock"],
      projectDir,
    );
    const { exitCode, stdout } = await runCommand(new CheckCommand(CLI_PROCESS), ["--json"], projectDir);

    const sagaDir = "src/contexts/ordering/sagas/fulfil-order";
    expect(created).toBe(`created ${join(sagaDir, "steps/reserve-stock.step.ts")}\n`);
    expect(exitCode).toBe(1);
    expect(stdout).toContain("Property 'on' is missing");
    expect(stdout).toContain("Property 'undo' is missing");
    expect(stdout).toContain("saga() must list at least one step inline.");
    expect(stdout).toContain("No saga runs this step.");
  });

  it("does not overwrite an existing file", async () => {
    const projectDir = createTempDir(tempDirs);
    await runNew(["port", "ordering/orders"], projectDir);

    await expect(runNew(["port", "ordering/orders"], projectDir)).rejects.toThrow(
      "already exists",
    );
  });

  it.each([
    [["command", "ordering", "place-order"], /Usage: fuchsia new command <context>\/<name>/],
    [["command", "ordering"], /Invalid command name/],
    [["command", "ordering/PlaceOrder"], /Invalid command name/],
    [["command", "ordering/delete"], /"delete" cannot be an export name/],
    [["command", "ordering/orders/place-order"], /Expected <context>\/<name>/],
    [["entity", "ordering/pricing/discounts/discount"], /Expected <context>\/\[<folder>\/\]<name>/],
    [["entity", "ordering/Pricing/discount"], /Invalid folder name/],
    [["page", "rpc"], /"\/rpc" belongs to the framework/],
    [["page", "AboutUs"], /Invalid page name/],
    [["step", "ordering/reserve-stock"], /Invalid step name/],
    [["service", "ordering/pricing"], /Expected one of: app, context, aggregate/],
  ])("rejects fuchsia new %j", async (args, message) => {
    await expect(runNew(args, createTempDir(tempDirs))).rejects.toThrow(message);
  });

  it("scaffolds an app that passes check", async () => {
    const parentDir = createTempDir(tempDirs);

    await runNew(["app", "hello-desk"], parentDir);
    const appDir = join(parentDir, "hello-desk");
    linkPackage(appDir, "fuchsiajs", CORE_PACKAGE_ROOT);
    linkPackage(appDir, "@types/node", join(CLI_PACKAGE_ROOT, "../../node_modules/@types/node"));
    const { exitCode, stdout, stderr } = await runCommand(new CheckCommand(CLI_PROCESS), [], appDir);

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    expect(stdout).toBe("Check passed: 3/3 examples passed\n");
  });

  it("does not scaffold an app in a directory that has files", async () => {
    const parentDir = createTempDir(tempDirs);
    mkdirSync(join(parentDir, "hello-desk"));
    writeFileSync(join(parentDir, "hello-desk/notes.txt"), "keep", "utf8");

    await expect(runNew(["app", "hello-desk"], parentDir)).rejects.toThrow("is not empty");
  });

  it("writes a guide for coding agents that names every folder", async () => {
    const projectDir = createTempDir(tempDirs);

    await runNew(["agents"], projectDir);

    const guide = readFileSync(join(projectDir, "AGENTS.md"), "utf8");
    expect(CONTEXT_FOLDERS.filter((folder) => !guide.includes(`\`${folder}/`))).toEqual([]);
  });

  it("fails check on a scaffolded command and page until access is chosen", async () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    await runNew(["command", "ordering/place-order"], projectDir);
    await runNew(["page", "ordering/order-list"], projectDir);
    await runNew(["page", "about-us"], projectDir);
    await runNew(["aggregate", "ordering/order"], projectDir);
    await runNew(["port", "ordering/order-lookup"], projectDir);

    const undecided = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);
    for (const file of [
      "src/contexts/ordering/operations/place-order.op.ts",
      "src/contexts/ordering/pages/order-list.page.ts",
      "src/pages/about-us.page.ts",
    ]) {
      const source = readFileSync(join(projectDir, file), "utf8");
      writeFileSync(
        join(projectDir, file),
        source.replace(/\/\/ Required: add access.*/, 'access: "public",'),
      );
    }
    const decided = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);

    expect(undecided.exitCode).toBe(1);
    expect(undecided.stderr).toContain("command() is missing the required 'access' property.");
    expect(undecided.stderr).toContain("page() is missing the required 'access' property.");
    expect(decided.stderr).toBe("");
    expect(decided.stdout).toBe("Check passed: 3/3 examples passed\n");
  });

  it("scaffolds an aggregate, an entity, a factory, and a strategy that pass check", async () => {
    const projectDir = createProjectWithCoreLink(tempDirs);
    await runNew(["aggregate", "ordering/order"], projectDir);
    await runNew(["entity", "ordering/order-line"], projectDir);
    await runNew(["factory", "ordering/order"], projectDir);
    await runNew(["strategy", "ordering/shipping-cost"], projectDir);

    const { exitCode, stderr } = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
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
        "  schema: { input: t.object({}), output: t.object({ ok: t.boolean() }), errors: {} },",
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

  function runNew(args: readonly string[], projectRoot: string): Promise<CommandRun> {
    return runCommand(new NewCommand(), args, projectRoot);
  }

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
          paths: { "@/*": ["./src/contexts/*"], "~/*": ["./src/*"] },
        },
        include: ["src"],
      }),
      "utf8",
    );
    return dir;
  }
});

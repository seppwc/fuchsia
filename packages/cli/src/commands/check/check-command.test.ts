import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CheckRule } from "@fuchsiajs/compiler";
import { afterEach, describe, expect, it } from "vitest";
import { CliProcess } from "../../command-line/cli-process";
import { runCommand } from "../../testing/run-command";
import { CheckCommand } from "./check-command";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../../..");
const BIN_PATH = resolve(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const CLI_PROCESS = new CliProcess(BIN_PATH);
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const MINIMAL_APP_FIXTURE = resolve(
  CLI_PACKAGE_ROOT,
  "test/fixtures/minimal-app",
);

const HOME_DIAGNOSTIC = {
  file: "home.ts",
  line: 3,
  rule: "no-home",
  message: "Do not write a home page.",
  fix: "Delete it.",
};
const warnAboutHome: CheckRule = () => [{ ...HOME_DIAGNOSTIC, failsFrom: "999.0.0" }];

describe("fuchsia check", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs a template page's examples alongside an operation of the same name", async () => {
    const projectDir = createProjectWithPage(
      'template: "./home.html"',
      "Goodbye",
    );

    const { exitCode, stdout, stderr } = await runCommand(
      new CheckCommand(CLI_PROCESS),
      [],
      projectDir,
    );

    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^greeting\.sayHello \(shows title\): .*\n$/);
  });

  it("reports view pages as skipped, because they need the app's renderer", async () => {
    const projectDir = createProjectWithPage(
      "view: (values) => values.title",
      "Goodbye",
    );

    const { exitCode, stdout, stderr } = await runCommand(
      new CheckCommand(CLI_PROCESS),
      [],
      projectDir,
    );

    expect(exitCode).toBe(0);
    expect(stdout).toBe("Check passed: 1/1 examples passed\n");
    expect(stderr).toContain(
      'warning: skipped the examples of "greeting.sayHello"',
    );
  });

  it("prints a failed example as JSON", async () => {
    const projectDir = createProjectWithPage(
      'template: "./home.html"',
      "Goodbye",
    );

    const { exitCode, stdout, stderr } = await runCommand(
      new CheckCommand(CLI_PROCESS),
      ["--json"],
      projectDir,
    );

    expect(exitCode).toBe(1);
    expect(stderr).toBe("");
    expect(JSON.parse(stdout)).toMatchObject({
      ok: false,
      diagnostics: [],
      examples: {
        total: 2,
        passed: 1,
        failures: [
          { operationName: "greeting.sayHello", exampleName: "shows title" },
        ],
      },
    });
  });

  it("passes with a failing example if it only runs the rules", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Goodbye");

    const result = await runCommand(new CheckCommand(CLI_PROCESS), ["--no-examples"], projectDir);

    expect(result).toEqual({
      exitCode: 0,
      stdout: "The rules pass. The examples did not run.\n",
      stderr: "",
    });
  });

  it("fails if a rule fails without running the examples", async () => {
    const projectDir = createProjectWithBrokenRule();

    const { exitCode, stderr } = await runCommand(
      new CheckCommand(CLI_PROCESS),
      ["--no-examples"],
      projectDir,
    );

    expect(exitCode).toBe(1);
    expect(stderr).toContain("[no-domain-io]");
  });

  it("does not watch and print JSON at the same time", async () => {
    const run = runCommand(new CheckCommand(CLI_PROCESS), ["--watch", "--json"], tmpdir());

    await expect(run).rejects.toThrow('"--watch" cannot be combined with "--json".');
  });

  it("prints a diagnostic and its fix as JSON", async () => {
    const projectDir = createProjectWithPage(
      'template: "./home.html"',
      "Hello",
    );
    writeFileSync(
      join(projectDir, "src/contexts/greeting/domain.ts"),
      "export const title: string = 1;\n",
      "utf8",
    );

    const { exitCode, stdout } = await runCommand(
      new CheckCommand(CLI_PROCESS),
      ["--json"],
      projectDir,
    );

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          rule: "typescript",
          line: 1,
          column: 14,
          fix: "Fix the TypeScript type or syntax error reported by the compiler.",
        }),
      ]),
    });
  });

  it("passes and runs the examples if rules only warn", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Hello");
    const command = new CheckCommand(CLI_PROCESS, { extraRules: [warnAboutHome] });

    const { exitCode, stdout, stderr } = await runCommand(command, [], projectDir);

    expect(exitCode).toBe(0);
    expect(stdout).toBe("Check passed: 2/2 examples passed\n");
    expect(stderr).toBe(
      "warning: home.ts:3:1 [no-home] Do not write a home page.\n" +
        "  fix: Delete it.\n" +
        "  This will fail from version 999.0.0.\n",
    );
  });

  it("prints warnings as JSON with the version that they fail from", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Hello");
    const command = new CheckCommand(CLI_PROCESS, { extraRules: [warnAboutHome] });

    const { stdout } = await runCommand(command, ["--json"], projectDir);

    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      diagnostics: [{ rule: "no-home", failsFrom: "999.0.0" }],
      examples: { passed: 2 },
    });
  });

  it("fails if the version of a warning has been reached", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Hello");
    const expired: CheckRule = () => [{ ...HOME_DIAGNOSTIC, failsFrom: "0.0.1" }];
    const command = new CheckCommand(CLI_PROCESS, { extraRules: [expired] });

    const { exitCode, stderr } = await runCommand(command, [], projectDir);

    expect(exitCode).toBe(1);
    expect(stderr).toBe("home.ts:3:1 [no-home] Do not write a home page.\n  fix: Delete it.\n");
  });

  it("fails if there is an error next to a warning", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Hello");
    const failHome: CheckRule = () => [{ ...HOME_DIAGNOSTIC, rule: "fail-home" }];
    const command = new CheckCommand(CLI_PROCESS, { extraRules: [warnAboutHome, failHome] });

    const { exitCode, stdout, stderr } = await runCommand(command, [], projectDir);

    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^warning: .*\[no-home\][^]*^home\.ts:3:1 \[fail-home\]/m);
  });

  it("passes with a rule off, and says so", async () => {
    const projectDir = createProjectWithBrokenRule();
    writeFileSync(
      join(projectDir, "fuchsia.config.json"),
      '{ "rules": { "no-domain-io": "off" } }',
      "utf8",
    );

    const text = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);
    const json = await runCommand(new CheckCommand(CLI_PROCESS), ["--json"], projectDir);

    expect(text.exitCode).toBe(0);
    expect(text.stderr).toBe('note: "no-domain-io" is off in fuchsia.config.json\n');
    expect(JSON.parse(json.stdout)).toMatchObject({ ok: true, disabledRules: ["no-domain-io"] });
  });

  it("fails on the same project with every rule on", async () => {
    const projectDir = createProjectWithBrokenRule();

    const { exitCode, stderr } = await runCommand(new CheckCommand(CLI_PROCESS), [], projectDir);

    expect(exitCode).toBe(1);
    expect(stderr).toContain("[no-domain-io]");
  });

  it("keeps what the project prints out of the JSON", () => {
    const projectDir = createProjectWithPage(
      "view: (values) => values.title",
      "Hello",
    );
    const pagePath = join(
      projectDir,
      "src/contexts/greeting/pages/say-hello.page.ts",
    );
    appendFileSync(pagePath, '\nconsole.log("page loaded");\n', "utf8");

    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [BIN_PATH, "check", "--json"],
      { cwd: projectDir, encoding: "utf8" },
    );

    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      skippedPages: ["greeting.sayHello"],
    });
    expect(stderr).toContain("page loaded");
  });

  function createProjectWithBrokenRule(): string {
    const projectDir = createProjectWithPage('template: "./home.html"', "Hello");
    const domainDir = join(projectDir, "src/contexts/greeting/domain");
    mkdirSync(domainDir, { recursive: true });
    writeFileSync(join(domainDir, "today.ts"), "export const today = () => Date.now();\n", "utf8");
    return projectDir;
  }

  function createProjectWithPage(
    renderOption: string,
    expectedText: string,
  ): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-check-test-"));
    tempDirs.push(projectDir);
    cpSync(MINIMAL_APP_FIXTURE, projectDir, { recursive: true });
    rmSync(join(projectDir, "src/server.ts"));
    mkdirSync(join(projectDir, "node_modules"), { recursive: true });
    symlinkSync(
      CORE_PACKAGE_ROOT,
      join(projectDir, "node_modules/fuchsiajs"),
      "dir",
    );

    const pagesDir = join(projectDir, "src/contexts/greeting/pages");
    mkdirSync(pagesDir);
    writeFileSync(join(pagesDir, "home.html"), "<h1>{{ title }}</h1>", "utf8");
    writeFileSync(
      join(pagesDir, "say-hello.page.ts"),
      `import { page, t } from "fuchsiajs";
export const sayHello = page({
  access: "public",
  input: t.object({}),
  data: t.object({ title: t.string() }),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({ title: "Hello" }),
  ${renderOption},
  examples: [{ name: "shows title", input: {}, expect: { contains: "${expectedText}" } }],
});`,
      "utf8",
    );
    return projectDir;
  }
});

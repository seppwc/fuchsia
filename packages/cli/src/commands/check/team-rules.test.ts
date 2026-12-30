import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const PACKAGES = resolve(__dirname, "../../../..");
const BIN_PATH = join(PACKAGES, "cli/dist/bin.mjs");
const MINIMAL_APP = join(PACKAGES, "cli/test/fixtures/minimal-app");
const NO_CLOCK_RULE = `import { rule } from "fuchsiajs/rules";
export const noClock = rule("acme/no-clock", {
  why: "Tests cannot control the clock.",
  check: ({ findGlobals, report }) =>
    findGlobals("Date").forEach(({ node }) =>
      report(node, { message: "Do not use Date.", fix: "Use the Clock port." }),
    ),
});`;

describe("rules of a team", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds a rule in rules/, and prints its reason", () => {
    const projectDir = createProject({
      "rules/no-clock.rule.ts": NO_CLOCK_RULE,
      "src/clock.ts": "export const now = () => Date.now();\n",
    });

    const { status, stderr } = runCli(projectDir, "check");

    expect(status).toBe(1);
    expect(stderr).toBe(
      `${join(projectDir, "src/clock.ts")}:1:26 [acme/no-clock] Do not use Date.\n` +
        "  why: Tests cannot control the clock.\n" +
        "  fix: Use the Clock port.\n",
    );
  });

  it("only warns about a rule that is set to warn", () => {
    const projectDir = createProject({
      "rules/no-clock.rule.ts": NO_CLOCK_RULE,
      "src/clock.ts": "export const now = () => Date.now();\n",
      "fuchsia.config.json": '{ "rules": { "acme/no-clock": "warn" } }',
    });

    const { status, stdout } = runCli(projectDir, "check", "--json");

    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      diagnostics: [
        { rule: "acme/no-clock", severity: "warning", why: "Tests cannot control the clock." },
      ],
      examples: { passed: 1 },
    });
  });

  it("runs the rules of a package that has only ES modules", () => {
    const projectDir = createProject({
      "node_modules/@acme/fuchsia-rules/package.json":
        '{ "name": "@acme/fuchsia-rules", "type": "module", "exports": "./index.js" }',
      "node_modules/@acme/fuchsia-rules/index.js": NO_CLOCK_RULE,
      "src/clock.ts": "export const now = () => Date.now();\n",
      "fuchsia.config.json": '{ "extends": ["@acme/fuchsia-rules"] }',
    });

    const { status, stderr } = runCli(projectDir, "check");

    expect(status).toBe(1);
    expect(stderr).toContain("[acme/no-clock]");
  });

  it("creates a rule that has to be completed, with a test that runs", () => {
    const projectDir = createProject({});

    const created = runCli(projectDir, "new", "rule", "acme/no-some-package");
    const incomplete = runCli(projectDir, "check");
    completeRule(join(projectDir, "rules/no-some-package/no-some-package.rule.ts"));
    const complete = runCli(projectDir, "check");
    const tests = runNode(projectDir, "--test", "rules/no-some-package/no-some-package.test.ts");

    expect(created.stdout).toBe(
      "created rules/no-some-package/no-some-package.rule.ts\ncreated rules/no-some-package/no-some-package.test.ts\n",
    );
    expect(incomplete.status).toBe(1);
    expect(incomplete.stderr).toBe('Rule "acme/no-some-package" needs a "why".\n');
    expect(complete).toMatchObject({ status: 0, stderr: "" });
    expect(tests).toMatchObject({ status: 0, stdout: expect.stringMatching(/pass 2\b/) });
  });

  it("says what to install if a rule test cannot find the compiler", () => {
    const projectDir = createProject({
      "rules/no-clock.rule.ts": NO_CLOCK_RULE,
      "rules/no-clock.test.ts":
        'import { testRule } from "fuchsiajs/rules"; import { noClock } from "./no-clock.rule.ts"; testRule(noClock, {});',
    });
    rmSync(join(projectDir, "node_modules/@fuchsiajs"), { recursive: true });

    const { status, stderr } = runNode(projectDir, "rules/no-clock.test.ts");

    expect(status).toBe(1);
    expect(stderr).toContain('testRule() could not load "@fuchsiajs/compiler". Add it to the devDependencies');
  });

  it.each([["no-team"], ["acme/a/b"], ["Acme/rule"]])("does not create a rule %s", (name) => {
    const { status, stderr } = runCli(createProject({}), "new", "rule", name);

    expect(status).toBe(1);
    expect(stderr).toMatch(/Invalid (rule name|target|team name)/);
  });

  function createProject(files: Readonly<Record<string, string>>): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-team-rules-"));
    tempDirs.push(projectDir);
    cpSync(MINIMAL_APP, projectDir, { recursive: true });
    rmSync(join(projectDir, "src/server.ts"));
    mkdirSync(join(projectDir, "node_modules/@fuchsiajs"), { recursive: true });
    symlinkSync(join(PACKAGES, "core"), join(projectDir, "node_modules/fuchsiajs"), "dir");
    symlinkSync(join(PACKAGES, "compiler"), join(projectDir, "node_modules/@fuchsiajs/compiler"), "dir");
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return projectDir;
  }

  function completeRule(rulePath: string): void {
    const source = readFileSync(rulePath, "utf8");
    writeFileSync(rulePath, source.replace('why: ""', 'why: "It is not maintained."'));
  }

  function runCli(projectDir: string, ...args: readonly string[]) {
    return runNode(projectDir, BIN_PATH, ...args);
  }

  function runNode(cwd: string, ...args: readonly string[]) {
    // pnpm sets NODE_PATH, with which a project finds packages that it does not have.
    const env = { ...process.env, NODE_OPTIONS: "", NODE_PATH: "", NODE_TEST_CONTEXT: undefined };
    return spawnSync(process.execPath, args, { cwd, encoding: "utf8", env });
  }
});

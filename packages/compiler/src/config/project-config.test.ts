import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, loadProjectConfig, portUsageRule, type CheckRule } from "../index";

describe("fuchsia.config.json", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves every rule on without a file", () => {
    const projectDir = createProject();

    expect(loadProjectConfig(projectDir)).toEqual({
      extends: [],
      configuredRules: [],
      disabledRules: [],
      warningRules: [],
    });
  });

  it("reads the packages and what each rule is set to", () => {
    const projectDir = createProject(
      '{ "extends": ["@acme/rules"], "rules": { "thin-run": "off", "single-save": "on", "acme/names": "warn" } }',
    );

    expect(loadProjectConfig(projectDir)).toEqual({
      extends: ["@acme/rules"],
      configuredRules: ["thin-run", "single-save", "acme/names"],
      disabledRules: ["thin-run"],
      warningRules: ["acme/names"],
    });
  });

  it("allows comments and trailing commas", () => {
    const projectDir = createProject(`{
      "rules": {
        // Remove this once billing has moved to domain/.
        "thin-run": "off",
      },
    }`);

    expect(loadProjectConfig(projectDir).disabledRules).toEqual(["thin-run"]);
  });

  it.each([
    ['{\n"rules": ', "line 2: Expression expected."],
    ["[]", "it must contain an object."],
    ['{ "rule": {} }', 'there is no option "rule". Expected one of: extends, rules.'],
    ['{ "extends": "@acme/rules" }', '"extends" must be a list of packages'],
    ['{ "rules": ["thin-run"] }', '"rules" must be an object'],
    ['{ "rules": { "thin-runs": "off" } }', 'there is no rule "thin-runs". Expected <team>/<name>, or one of:'],
    ['{ "rules": { "thin-run": false } }', '"thin-run" must be "on", "warn", or "off".'],
    ['{ "rules": { "typescript": "off" } }', '"typescript" cannot be configured'],
    ['{ "rules": { "context-layout": "off" } }', '"context-layout" cannot be configured'],
  ])("rejects %s", (config, message) => {
    const projectDir = createProject(config);

    expect(() => checkProject(projectDir)).toThrow(`Invalid fuchsia.config.json: ${message}`);
  });

  it("checks a project without the rules that are off", () => {
    const projectDir = createProject('{ "rules": { "no-domain-io": "off" } }');

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["import-paths"]);
  });

  it("only warns about a rule that is set to warn", () => {
    const projectDir = createProject('{ "rules": { "no-domain-io": "warn" } }');

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map(({ rule, severity }) => `${severity} ${rule}`)).toEqual([
      "error import-paths",
      "warning no-domain-io",
    ]);
  });

  it("tells apart two rules that one function checks", () => {
    const projectDir = createProject('{ "rules": { "single-save": "off" } }');
    const reportBoth: CheckRule = () =>
      ["single-save", "read-port-only"].map((rule) => ({
        file: "order.ts",
        rule,
        message: "Wrong.",
        fix: "Fix it.",
      }));

    const diagnostics = checkProject(projectDir, { rules: [portUsageRule, reportBoth] });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["read-port-only"]);
  });

  /** Its `order.ts` breaks `no-domain-io` and `import-paths`. */
  function createProject(config?: string): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-config-"));
    tempDirs.push(projectDir);
    const domainDir = join(projectDir, "src/contexts/ordering/domain");
    mkdirSync(join(domainDir, "orders/lines"), { recursive: true });
    writeFileSync(join(domainDir, "money.ts"), "export const CENTS = 100;\n");
    writeFileSync(
      join(domainDir, "orders/lines/order.ts"),
      'import { CENTS } from "../../money";\nexport const total = CENTS * Date.now();\n',
    );
    if (config !== undefined) {
      writeFileSync(join(projectDir, "fuchsia.config.json"), config);
    }
    return projectDir;
  }
});

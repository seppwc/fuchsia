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

    expect(loadProjectConfig(projectDir)).toEqual({ disabledRules: [] });
  });

  it("turns off only the rules that are off", () => {
    const projectDir = createProject('{ "rules": { "thin-run": "off", "single-save": "on" } }');

    expect(loadProjectConfig(projectDir)).toEqual({ disabledRules: ["thin-run"] });
  });

  it.each([
    ['{ "rules": ', "it is not valid JSON"],
    ["[]", "it must contain an object"],
    ['{ "rule": {} }', 'there is no option "rule". Expected "rules".'],
    ['{ "rules": ["thin-run"] }', '"rules" must be an object'],
    ['{ "rules": { "thin-runs": "off" } }', 'there is no rule "thin-runs". Expected one of:'],
    ['{ "rules": { "thin-run": false } }', '"thin-run" must be "on" or "off".'],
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

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { rule } from "fuchsiajs/rules";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, loadTeamRules } from "../index";

/** Written out, because the files of these projects cannot import the source of this package. */
function renderRule(name: string): string {
  return `export const found = { kind: "rule", name: "${name}", why: "Because.", check() {} };`;
}

describe("loadTeamRules", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds nothing in a project without rules", async () => {
    expect(await loadTeamRules(createProject({}))).toEqual([]);
  });

  it("finds the rules of packages and of rules/, also in subfolders", async () => {
    const projectDir = createProject({
      "fuchsia.config.json": '{ "extends": ["acme-rules"], "rules": { "acme/shared": "off" } }',
      "node_modules/acme-rules/package.json": '{ "main": "index.mjs" }',
      "node_modules/acme-rules/index.mjs": renderRule("acme/shared"),
      "rules/names.rule.ts": renderRule("acme/names"),
      "rules/http/ports.rule.ts": renderRule("acme/ports"),
      "rules/helper.ts": "export const helper = 1;",
    });

    const rules = await loadTeamRules(projectDir);

    expect(rules.map(({ name }) => name)).toEqual(["acme/shared", "acme/ports", "acme/names"]);
  });

  it.each<[string, Readonly<Record<string, string>>]>([
    ['"rules/empty.rule.ts" must export at least one rule().', { "rules/empty.rule.ts": "export {};" }],
    [
      'Both "rules/a.rule.ts" and "rules/b.rule.ts" have a rule "acme/same".',
      { "rules/a.rule.ts": renderRule("acme/same"), "rules/b.rule.ts": renderRule("acme/same") },
    ],
    [
      'Could not find "missing-rules", which fuchsia.config.json extends.',
      { "fuchsia.config.json": '{ "extends": ["missing-rules"] }' },
    ],
    [
      'there is no rule "acme/typo". Rules of your team: acme/name.',
      {
        "fuchsia.config.json": '{ "rules": { "acme/typo": "on" } }',
        "rules/name.rule.ts": renderRule("acme/name"),
      },
    ],
  ])("fails with: %s", async (message, files) => {
    await expect(loadTeamRules(createProject(files))).rejects.toThrow(message);
  });

  it("does not run a rule that is off", () => {
    const projectDir = createProject({
      "fuchsia.config.json": '{ "rules": { "acme/broken": "off" } }',
      "src/a.ts": "export {};",
    });
    const broken = rule("acme/broken", {
      why: "Because.",
      check: () => {
        throw new Error("ran");
      },
    });

    expect(checkProject(projectDir, { rules: [], extraRules: [broken] })).toEqual([]);
  });

  function createProject(files: Readonly<Record<string, string>>): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-load-rules-"));
    tempDirs.push(projectDir);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return projectDir;
  }
});

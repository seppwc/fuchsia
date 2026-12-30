import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { CONFIGURABLE_RULES, REQUIRED_RULES } from "./project-config";

const RULES_PAGE = resolve(
  __dirname,
  "../../../../apps/docs/pages/docs/tools/architecture-rules.mdx",
);
const COMPILER_RULES = resolve(__dirname, "../rules");
const TABLE_ROW = /^\| `([a-z-]+)` \|/gm;
/** The ID is a constant, the `rule` of a diagnostic, or an argument with a hyphen on its own line. */
const RULE_ID = /(?:RULE_NAME = |\brule: |^\s+(?="[a-z]+-))"([a-z-]+)"[;,]$/gm;

it("documents every rule, and which ones are always on", () => {
  const documentedRules = findAll(readRulesTable(), TABLE_ROW);

  expect(documentedRules.sort()).toEqual([...REQUIRED_RULES, ...CONFIGURABLE_RULES].sort());
});

it("can configure every rule that reports a problem", () => {
  const reportedRules = new Set(findRuleSources().flatMap((source) => findAll(source, RULE_ID)));

  expect([...reportedRules].sort()).toEqual([...REQUIRED_RULES, ...CONFIGURABLE_RULES].sort());
});

function readRulesTable(): string {
  const [, afterHeader = ""] = readFileSync(RULES_PAGE, "utf8").split("| Rule ID |");
  const [table = ""] = afterHeader.split("\n\n");
  return table;
}

function findRuleSources(): string[] {
  return readdirSync(COMPILER_RULES, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => readFileSync(join(COMPILER_RULES, file), "utf8"));
}

function findAll(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map(([, ruleId = ""]) => ruleId);
}

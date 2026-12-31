import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isTeamRuleName } from "fuchsiajs/rules";
import ts from "typescript";

export const CONFIG_FILE = "fuchsia.config.json";

/** The IDs of the built-in rules that `fuchsia.config.json` can configure. */
export const CONFIGURABLE_RULES = Object.freeze([
  "definition-location",
  "context-boundary",
  "import-paths",
  "context-contract",
  "unique-events",
  "package-imports",
  "adapter-io",
  "global-roles",
  "no-domain-io",
  "domain-loops",
  "port-declaration",
  "read-port-only",
  "single-save",
  "no-rehydrate",
  "checked-action-result",
  "use-factory",
  "single-create",
  "saga-steps",
  "thin-run",
  "operation-rules",
  "success-example",
  "template-and-public",
] as const);

export type ConfigurableRule = (typeof CONFIGURABLE_RULES)[number];

/** The other rules rely on these to find and understand the code that they check. */
export const REQUIRED_RULES: readonly string[] = Object.freeze(["typescript", "context-layout"]);

export interface ProjectConfig {
  /** The packages with rules to add. */
  readonly extends: readonly string[];
  /** Every rule that the file names, whatever it sets it to. */
  readonly configuredRules: readonly string[];
  readonly disabledRules: readonly string[];
  /** The rules that only warn. */
  readonly warningRules: readonly string[];
}

const RULE_SETTINGS = ["on", "warn", "off"] as const;
type RuleSetting = (typeof RULE_SETTINGS)[number];

const CONFIG_FIELDS = ["extends", "rules"];

function fail(problem: string): never {
  throw new Error(`Invalid ${CONFIG_FILE}: ${problem}`);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isConfigurableRule(rule: string): rule is ConfigurableRule {
  return CONFIGURABLE_RULES.some((configurable) => configurable === rule);
}

/** The code of a TypeScript error, whose text always names `tsconfig.json`. */
const ROOT_IS_NOT_AN_OBJECT = 5092;

function describeSyntaxError({ code, file, start, messageText }: ts.Diagnostic): string {
  if (code === ROOT_IS_NOT_AN_OBJECT) {
    return "it must contain an object.";
  }
  const reason = ts.flattenDiagnosticMessageText(messageText, "\n");
  return file && start !== undefined
    ? `line ${file.getLineAndCharacterOfPosition(start).line + 1}: ${reason}`
    : reason;
}

/** Allows comments and trailing commas, as `tsconfig.json` does. */
function parseConfig(text: string): Readonly<Record<string, unknown>> {
  const { config, error } = ts.parseConfigFileTextToJson(CONFIG_FILE, text);
  if (error) {
    return fail(describeSyntaxError(error));
  }
  return config;
}

function assertConfigurable(rule: string): void {
  if (REQUIRED_RULES.includes(rule)) {
    fail(`"${rule}" cannot be configured, because the other rules rely on it.`);
  }
  if (!isConfigurableRule(rule) && !isTeamRuleName(rule)) {
    fail(
      `there is no rule "${rule}". Expected <team>/<name>, or one of: ${CONFIGURABLE_RULES.join(", ")}.`,
    );
  }
}

function parseRuleSettings(rules: unknown): (readonly [rule: string, setting: RuleSetting])[] {
  if (!isRecord(rules)) {
    return fail('"rules" must be an object, such as { "thin-run": "off" }.');
  }
  return Object.entries(rules).map(([rule, value]) => {
    assertConfigurable(rule);
    const setting = RULE_SETTINGS.find((known) => known === value);
    return setting === undefined
      ? fail(`"${rule}" must be "on", "warn", or "off".`)
      : ([rule, setting] as const);
  });
}

function parseExtends(packages: unknown): readonly string[] {
  if (!Array.isArray(packages) || !packages.every((name) => typeof name === "string" && name !== "")) {
    return fail('"extends" must be a list of packages, such as ["@acme/fuchsia-rules"].');
  }
  return packages;
}

/** Reads `fuchsia.config.json` in `projectRoot`. Without that file, every rule is on. */
export function loadProjectConfig(projectRoot: string): ProjectConfig {
  const configPath = join(projectRoot, CONFIG_FILE);
  const config = existsSync(configPath) ? parseConfig(readFileSync(configPath, "utf8")) : {};
  const unknownField = Object.keys(config).find((field) => !CONFIG_FIELDS.includes(field));
  if (unknownField !== undefined) {
    return fail(`there is no option "${unknownField}". Expected one of: ${CONFIG_FIELDS.join(", ")}.`);
  }

  const settings = parseRuleSettings(config.rules ?? {});
  const namesWith = (wanted: RuleSetting) =>
    settings.filter(([, setting]) => setting === wanted).map(([rule]) => rule);
  return {
    extends: parseExtends(config.extends ?? []),
    configuredRules: settings.map(([rule]) => rule),
    disabledRules: namesWith("off"),
    warningRules: namesWith("warn"),
  };
}

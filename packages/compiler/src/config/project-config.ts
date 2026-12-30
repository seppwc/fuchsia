import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_FILE = "fuchsia.config.json";

/** The IDs of the rules that `fuchsia.config.json` can turn off. */
export const CONFIGURABLE_RULES = Object.freeze([
  "definition-location",
  "context-boundary",
  "import-paths",
  "context-contract",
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
  readonly disabledRules: readonly ConfigurableRule[];
}

const DEFAULT_CONFIG: ProjectConfig = { disabledRules: [] };

function fail(problem: string): never {
  throw new Error(`Invalid ${CONFIG_FILE}: ${problem}`);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isConfigurableRule(rule: string): rule is ConfigurableRule {
  return CONFIGURABLE_RULES.some((configurable) => configurable === rule);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    return fail(`it is not valid JSON. ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertConfigurable(rule: string): asserts rule is ConfigurableRule {
  if (REQUIRED_RULES.includes(rule)) {
    fail(`"${rule}" cannot be configured, because the other rules rely on it.`);
  }
  if (!isConfigurableRule(rule)) {
    fail(`there is no rule "${rule}". Expected one of: ${CONFIGURABLE_RULES.join(", ")}.`);
  }
}

function findDisabledRules(rules: unknown): ConfigurableRule[] {
  if (!isRecord(rules)) {
    return fail('"rules" must be an object, such as { "thin-run": "off" }.');
  }
  return Object.entries(rules).flatMap(([rule, setting]) => {
    assertConfigurable(rule);
    if (setting !== "on" && setting !== "off") {
      return fail(`"${rule}" must be "on" or "off".`);
    }
    return setting === "off" ? [rule] : [];
  });
}

/** Reads `fuchsia.config.json` in `projectRoot`. Without that file, every rule is on. */
export function loadProjectConfig(projectRoot: string): ProjectConfig {
  const configPath = join(projectRoot, CONFIG_FILE);
  if (!existsSync(configPath)) {
    return DEFAULT_CONFIG;
  }

  const config = parseJson(readFileSync(configPath, "utf8"));
  if (!isRecord(config)) {
    return fail("it must contain an object.");
  }
  const unknownField = Object.keys(config).find((field) => field !== "rules");
  if (unknownField !== undefined) {
    return fail(`there is no option "${unknownField}". Expected "rules".`);
  }
  return { disabledRules: findDisabledRules(config.rules ?? {}) };
}

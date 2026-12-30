import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isTeamRule, isTeamRuleName, type TeamRule } from "fuchsiajs/rules";
import { CONFIG_FILE, loadProjectConfig } from "../config/project-config";
import { RULES_FOLDER } from "./run-team-rule";

const RULE_FILE = /\.rule\.ts$/;

interface RuleSource {
  /** As the project knows it: a path in `rules/`, or a package. */
  readonly name: string;
  readonly filePath: string;
}

interface LoadedRule {
  readonly rule: TeamRule;
  readonly source: string;
}

function findRuleFiles(projectRoot: string): RuleSource[] {
  const rulesDir = join(projectRoot, RULES_FOLDER);
  if (!existsSync(rulesDir)) {
    return [];
  }
  return readdirSync(rulesDir, { recursive: true, encoding: "utf8" })
    .filter((path) => RULE_FILE.test(path))
    .sort()
    .map((path) => ({ name: join(RULES_FOLDER, path), filePath: join(rulesDir, path) }));
}

function resolvePackage(name: string, projectRoot: string): RuleSource {
  try {
    const { resolve: resolveFromProject } = createRequire(join(projectRoot, "package.json"));
    return { name, filePath: resolveFromProject(name) };
  } catch (error) {
    throw new Error(
      `Could not find "${name}", which ${CONFIG_FILE} extends. Install it, and check that the "exports" of its package.json have a "default".`,
      { cause: error },
    );
  }
}

async function importRules({ name, filePath }: RuleSource): Promise<LoadedRule[]> {
  const exports = (await import(pathToFileURL(filePath).href)) as Readonly<Record<string, unknown>>;
  const rules = Object.values(exports).filter(isTeamRule);
  if (rules.length === 0) {
    throw new Error(`"${name}" must export at least one rule().`);
  }
  return rules.map((rule) => ({ rule, source: name }));
}

function assertUniqueNames(loadedRules: readonly LoadedRule[]): void {
  const sources = new Map<string, string>();
  for (const { rule, source } of loadedRules) {
    const otherSource = sources.get(rule.name);
    if (otherSource !== undefined) {
      throw new Error(`Both "${otherSource}" and "${source}" have a rule "${rule.name}".`);
    }
    sources.set(rule.name, source);
  }
}

function assertKnownNames(configuredRules: readonly string[], teamRules: readonly TeamRule[]): void {
  const knownNames = teamRules.map(({ name }) => name);
  const unknownName = configuredRules
    .filter(isTeamRuleName)
    .find((name) => !knownNames.includes(name));
  if (unknownName !== undefined) {
    const found = knownNames.length > 0 ? knownNames.join(", ") : "none";
    throw new Error(
      `Invalid ${CONFIG_FILE}: there is no rule "${unknownName}". Rules of your team: ${found}.`,
    );
  }
}

/**
 * Imports the `.rule.ts` files in `rules/` and its subfolders, and those of the packages in `extends` of
 * `fuchsia.config.json`. Pass them to `checkProject()` as `extraRules`.
 */
export async function loadTeamRules(projectRoot: string): Promise<TeamRule[]> {
  const root = resolve(projectRoot);
  const config = loadProjectConfig(root);
  const sources = [
    ...config.extends.map((name) => resolvePackage(name, root)),
    ...findRuleFiles(root),
  ];
  const loadedRules: LoadedRule[] = [];
  for (const source of sources) {
    loadedRules.push(...(await importRules(source)));
  }
  assertUniqueNames(loadedRules);

  const teamRules = loadedRules.map(({ rule }) => rule);
  assertKnownNames(config.configuredRules, teamRules);
  return teamRules;
}

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const PACKAGE_JSON_PATHS = [
  "packages/core/package.json",
  "packages/compiler/package.json",
  "packages/cli/package.json",
];

const VERSION_SOURCE_PATHS = [
  "packages/core/src/index.ts",
  "packages/compiler/src/index.ts",
  "packages/cli/src/index.ts",
];

const VERSION_CONSTANT = /(?<=^export const (?:[A-Z]+_)?VERSION = ")[^"]+(?=";$)/m;

const GROUP_ORDER = [
  ["feat", "Features"],
  ["fix", "Bug Fixes"],
  ["refactor", "Refactors"],
  ["docs", "Documentation"],
  ["perf", "Performance"],
  ["test", "Tests"],
  ["chore", "Maintenance"],
];

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  }).trim();
}

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function resolveNextVersion(currentVersion, input) {
  if (!input) {
    throw new Error(
      "Usage: pnpm release:tag <patch|minor|major|x.y.z> [--dry-run]"
    );
  }

  const parts = parseSemver(currentVersion);
  if (!parts) {
    throw new Error(`Invalid current version "${currentVersion}"`);
  }

  const [major, minor, patch] = parts;
  if (input === "patch") return `${major}.${minor}.${patch + 1}`;
  if (input === "minor") return `${major}.${minor + 1}.0`;
  if (input === "major") return `${major + 1}.0.0`;

  const clean = input.replace(/^v/, "");
  if (!parseSemver(clean)) {
    throw new Error(
      `Invalid version "${input}". Expected patch, minor, major, or x.y.z.`
    );
  }
  return clean;
}

function getLatestTag() {
  const tags = run("git", ["tag", "--sort=-v:refname"])
    .split("\n")
    .map((t) => t.trim())
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
  return tags[0] ?? null;
}

function buildChangelogSection(version, prevTag) {
  const range = prevTag ? `${prevTag}..HEAD` : "HEAD";
  const rawLog = run("git", ["log", range, "--pretty=format:%h\t%s"]);
  const commits = rawLog
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash, ...rest] = line.split("\t");
      return { hash, subject: rest.join("\t") };
    })
    .filter(
      ({ subject }) =>
        !subject.startsWith("chore(release):") &&
        !subject.startsWith("Merge pull request ")
    );

  const grouped = new Map();
  for (const [key] of GROUP_ORDER) {
    grouped.set(key, []);
  }

  for (const commit of commits) {
    const match = /^([a-z]+)(?:\([^)]+\))?:\s*(.+)$/.exec(commit.subject);
    const type = match ? match[1] : "chore";
    const text = commit.subject;
    const bucket = grouped.has(type) ? type : "chore";
    grouped.get(bucket).push(`- ${text} (\`${commit.hash}\`)`);
  }

  const today = new Date().toISOString().slice(0, 10);
  const lines = [`## v${version} (${today})`, ""];

  let hasEntries = false;
  for (const [key, title] of GROUP_ORDER) {
    const entries = grouped.get(key);
    if (entries.length === 0) continue;
    hasEntries = true;
    lines.push(`### ${title}`, "", ...entries, "");
  }

  if (!hasEntries) {
    lines.push("- Maintenance release.", "");
  }

  return lines.join("\n");
}

function updateChangelog(version, prevTag, dryRun) {
  const changelogPath = path.resolve("CHANGELOG.md");
  const section = buildChangelogSection(version, prevTag);

  const existing = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, "utf8")
    : "# Changelog\n\n";

  const header = "# Changelog\n\n";
  const body = existing.startsWith("# Changelog")
    ? existing.replace(/^# Changelog\s*\n*/, "")
    : existing;

  const nextContent = `${header}${section}\n${body}`.replace(/\n{3,}/g, "\n\n");

  if (!dryRun) {
    fs.writeFileSync(changelogPath, nextContent, "utf8");
  }

  return section;
}

function buildVersionSources(version) {
  return VERSION_SOURCE_PATHS.map((relPath) => {
    const absPath = path.resolve(relPath);
    const source = fs.readFileSync(absPath, "utf8");
    if (!VERSION_CONSTANT.test(source)) {
      throw new Error(`Could not find a version constant in "${relPath}".`);
    }
    return { absPath, content: source.replace(VERSION_CONSTANT, version) };
  });
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const versionArg = args.find((arg) => !arg.startsWith("--"));

  const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== "main") {
    throw new Error(`Must run on "main" (currently on "${branch}").`);
  }

  const status = run("git", ["status", "--porcelain"]);
  if (status) {
    throw new Error("Working tree must be clean before releasing.");
  }

  run("git", ["fetch", "origin", "main", "--tags"]);
  const localHead = run("git", ["rev-parse", "HEAD"]);
  const remoteHead = run("git", ["rev-parse", "origin/main"]);
  if (localHead !== remoteHead) {
    throw new Error(
      `Local main (${localHead.slice(0, 7)}) differs from origin/main (${remoteHead.slice(0, 7)}). Pull or push first.`
    );
  }

  const prevTag = getLatestTag();
  const rootPkg = JSON.parse(
    fs.readFileSync(path.resolve(PACKAGE_JSON_PATHS[0]), "utf8")
  );
  const nextVersion = resolveNextVersion(rootPkg.version, versionArg);
  const nextTag = `v${nextVersion}`;

  const existingTag = run("git", ["tag", "-l", nextTag]);
  if (existingTag) {
    throw new Error(`Tag "${nextTag}" already exists.`);
  }

  const versionSources = buildVersionSources(nextVersion);
  const section = updateChangelog(nextVersion, prevTag, dryRun);

  if (dryRun) {
    console.log(`[dry-run] Would bump packages to ${nextVersion}`);
    console.log(`[dry-run] Would tag ${nextTag} and push main + ${nextTag}`);
    console.log("\n" + section);
    return;
  }

  for (const relPath of PACKAGE_JSON_PATHS) {
    const absPath = path.resolve(relPath);
    const pkg = JSON.parse(fs.readFileSync(absPath, "utf8"));
    pkg.version = nextVersion;
    fs.writeFileSync(absPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  }

  for (const { absPath, content } of versionSources) {
    fs.writeFileSync(absPath, content, "utf8");
  }

  run("git", [
    "add",
    ...PACKAGE_JSON_PATHS,
    ...VERSION_SOURCE_PATHS,
    "CHANGELOG.md",
  ]);
  run("git", ["commit", "-m", `chore(release): ${nextTag}`]);
  run("git", ["tag", nextTag]);
  run("git", ["push", "origin", "main", nextTag]);

  console.log(`Released ${nextTag} and pushed to origin.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

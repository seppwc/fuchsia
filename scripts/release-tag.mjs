import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parseChangeset, renderChangelogSection } from "./changelog.mjs";

const CHANGESET_DIRECTORY = ".changeset";

const PACKAGE_JSON_PATHS = [
  "packages/core/package.json",
  "packages/compiler/package.json",
  "packages/cli/package.json",
  "packages/rpc-client/package.json",
  "packages/postgres/package.json",
  "packages/mongo/package.json",
  "packages/lambda/package.json",
  "packages/cloud-function/package.json",
  "packages/jwt/package.json",
  "packages/opentelemetry/package.json",
  "packages/swagger/package.json",
  "packages/explorer/package.json",
  "packages/typescript-plugin/package.json",
];

const VERSION_SOURCE_PATHS = [
  "packages/core/src/index.ts",
  "packages/compiler/src/version.ts",
  "packages/cli/src/index.ts",
];

const VERSION_CONSTANT = /(?<=^export const (?:[A-Z]+_)?VERSION = ")[^"]+(?=";$)/m;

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

function findChangesetPaths() {
  return fs
    .readdirSync(CHANGESET_DIRECTORY)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => path.join(CHANGESET_DIRECTORY, file));
}

function readChangeset(changesetPath) {
  return parseChangeset(changesetPath, fs.readFileSync(changesetPath, "utf8"));
}

function updateChangelog(version, changesetPaths, dryRun) {
  const changelogPath = path.resolve("CHANGELOG.md");
  const date = new Date().toISOString().slice(0, 10);
  const section = renderChangelogSection(version, date, changesetPaths.map(readChangeset));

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
  const changesetPaths = findChangesetPaths();
  const section = updateChangelog(nextVersion, changesetPaths, dryRun);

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

  for (const changesetPath of changesetPaths) {
    fs.rmSync(changesetPath);
  }

  run("git", [
    "add",
    ...PACKAGE_JSON_PATHS,
    ...VERSION_SOURCE_PATHS,
    "CHANGELOG.md",
    CHANGESET_DIRECTORY,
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

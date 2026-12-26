const BREAKING = "breaking";
const OTHER = "chore";

const GROUP_TITLES = new Map([
  [BREAKING, "Breaking Changes"],
  ["feat", "Features"],
  ["fix", "Bug Fixes"],
  ["refactor", "Refactors"],
  ["docs", "Documentation"],
  ["perf", "Performance"],
  ["test", "Tests"],
  [OTHER, "Maintenance"],
]);

/** `type(scope)!: description`, where the scope and the `!` are optional. */
const CONVENTIONAL_SUBJECT = /^(?<type>[a-z]+)(?:\([^)]+\))?(?<breaking>!)?:\s*.+$/;

function groupOf(subject) {
  const { type, breaking } = CONVENTIONAL_SUBJECT.exec(subject)?.groups ?? {};
  if (breaking) return BREAKING;
  return GROUP_TITLES.has(type) ? type : OTHER;
}

function isListed({ subject }) {
  return !subject.startsWith("chore(release):") && !subject.startsWith("Merge pull request ");
}

/** Renders the Markdown section of a release from its commits' `{ hash, subject }`. */
export function renderChangelogSection(version, date, commits) {
  const listed = commits.filter(isListed);
  const lines = [`## v${version} (${date})`, ""];

  for (const [group, title] of GROUP_TITLES) {
    const entries = listed
      .filter(({ subject }) => groupOf(subject) === group)
      .map(({ hash, subject }) => `- ${subject} (\`${hash}\`)`);
    if (entries.length > 0) {
      lines.push(`### ${title}`, "", ...entries, "");
    }
  }

  if (listed.length === 0) {
    lines.push("- Maintenance release.", "");
  }
  return lines.join("\n");
}

const FEATURES = "Features";
const FIXES = "Fixes";
const BREAKING_CHANGES = "Breaking Changes";
const GROUP_TITLES = [BREAKING_CHANGES, FEATURES, FIXES];
const TITLE_BY_BUMP = new Map([
  ["major", BREAKING_CHANGES],
  ["minor", FEATURES],
  ["patch", FIXES],
]);

const BREAKING_MARK = "**Breaking:**";
/** The packages with their bumps between two `---`, and then the text for users. */
const CHANGESET = /^---\n(?<packages>[\s\S]*?)\n---\n(?<text>[\s\S]*)$/;
const PACKAGE_BUMP = /^["']?[^"']+["']?:\s*(?<bump>major|minor|patch)$/;

function titleOf(bumps, text) {
  if (text.includes(BREAKING_MARK)) return BREAKING_CHANGES;
  const biggest = [...TITLE_BY_BUMP.keys()].find((bump) => bumps.includes(bump));
  return TITLE_BY_BUMP.get(biggest);
}

/** Reads the content of a `.changeset/<name>.md` file. */
export function parseChangeset(name, content) {
  const { packages, text } = CHANGESET.exec(content.replaceAll("\r\n", "\n"))?.groups ?? {};
  const bumps = packages?.split("\n").map((line) => PACKAGE_BUMP.exec(line.trim())?.groups.bump);
  if (!bumps || bumps.includes(undefined) || !text.trim()) {
    throw new Error(`Changeset "${name}" needs a bump for each package, and a text.`);
  }
  return { title: titleOf(bumps, text), text: text.trim() };
}

/** Indents the lines after the first one, so that lists and code stay part of the item. */
function renderItem({ text }) {
  return `- ${text.replace(/\n(?=[^\n])/g, "\n  ")}`;
}

/** Renders the Markdown section of a release from its parsed changesets. */
export function renderChangelogSection(version, date, changesets) {
  const groups = GROUP_TITLES.map((title) => ({
    title,
    items: changesets.filter((changeset) => changeset.title === title).map(renderItem),
  })).filter(({ items }) => items.length > 0);

  const body =
    groups.length === 0
      ? ["- Maintenance release."]
      : groups.map(({ title, items }) => `### ${title}\n\n${items.join("\n\n")}`);
  return `${[`## v${version} (${date})`, ...body].join("\n\n")}\n`;
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseChangeset, renderChangelogSection } from "./changelog.mjs";

const DATE = "2026-01-02";

test("lists what breaks an app first, and keeps its instructions", () => {
  const changesets = [
    parseChangeset("fix", '---\n"fuchsiajs": patch\n---\n\nHandle empty input.\n'),
    parseChangeset("add", '---\n"fuchsiajs": patch\n"@fuchsiajs/cli": minor\n---\n\nAdd `cors`.\n'),
    parseChangeset(
      "drop",
      '---\n"fuchsiajs": minor\n---\n\nRename ports.\n\n- **Breaking:** use `readPort()`.\n',
    ),
  ];

  const section = renderChangelogSection("1.0.0", DATE, changesets);

  assert.equal(
    section,
    [
      "## v1.0.0 (2026-01-02)",
      "",
      "### Breaking Changes",
      "",
      "- Rename ports.",
      "",
      "  - **Breaking:** use `readPort()`.",
      "",
      "### Features",
      "",
      "- Add `cors`.",
      "",
      "### Fixes",
      "",
      "- Handle empty input.",
      "",
    ].join("\n"),
  );
});

test("lists a major change as breaking without the mark", () => {
  const changeset = parseChangeset("drop", '---\n"fuchsiajs": major\n---\n\nRemove `old()`.\n');

  assert.match(renderChangelogSection("2.0.0", DATE, [changeset]), /### Breaking Changes/);
});

test("says when a release has no changes for users", () => {
  const section = renderChangelogSection("1.0.1", DATE, []);

  assert.equal(section, "## v1.0.1 (2026-01-02)\n\n- Maintenance release.\n");
});

for (const [problem, content] of [
  ["no bumps", "Handle empty input.\n"],
  ["an unknown bump", '---\n"fuchsiajs": huge\n---\n\nHandle empty input.\n'],
  ["no text", '---\n"fuchsiajs": patch\n---\n'],
]) {
  test(`rejects a changeset with ${problem}`, () => {
    assert.throws(() => parseChangeset("broken", content), /Changeset "broken" needs/);
  });
}

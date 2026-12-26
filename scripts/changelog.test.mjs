import assert from "node:assert/strict";
import { test } from "node:test";
import { renderChangelogSection } from "./changelog.mjs";

test("lists breaking changes first, with or without a scope", () => {
  const section = renderChangelogSection("1.0.0", "2026-01-02", [
    { hash: "a1", subject: "fix: handle empty input" },
    { hash: "b2", subject: "feat(core)!: rename ports" },
    { hash: "c3", subject: "feat!: drop defaults" },
    { hash: "d4", subject: "Tidy up" },
  ]);

  assert.equal(
    section,
    [
      "## v1.0.0 (2026-01-02)",
      "",
      "### Breaking Changes",
      "",
      "- feat(core)!: rename ports (`b2`)",
      "- feat!: drop defaults (`c3`)",
      "",
      "### Bug Fixes",
      "",
      "- fix: handle empty input (`a1`)",
      "",
      "### Maintenance",
      "",
      "- Tidy up (`d4`)",
      "",
    ].join("\n"),
  );
});

test("leaves out release and merge commits", () => {
  const section = renderChangelogSection("1.0.1", "2026-01-02", [
    { hash: "a1", subject: "chore(release): v1.0.0" },
    { hash: "b2", subject: "Merge pull request #1 from a/b" },
  ]);

  assert.equal(section, "## v1.0.1 (2026-01-02)\n\n- Maintenance release.\n");
});

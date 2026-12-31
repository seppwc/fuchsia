import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const DIST_DIR = resolve(__dirname, "../dist");

describe("the built entry points", () => {
  // Results are recognized by the WeakSet that has them, so a second copy would reject them.
  it.each([".mjs", ".cjs"])("share one record of results in %s", (extension) => {
    const files = readdirSync(DIST_DIR, { recursive: true, encoding: "utf8" });

    const filesWithResults = files.filter(
      (file) =>
        file.endsWith(extension) &&
        readFileSync(join(DIST_DIR, file), "utf8").includes("okInstances = "),
    );

    expect(filesWithResults).toHaveLength(1);
  });
});

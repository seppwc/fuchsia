import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPILER_VERSION } from "./index";

describe("@fuchsiajs/compiler", () => {
  it("exports the version from package.json", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, "../package.json"), "utf8"),
    ) as { version: string };

    expect(COMPILER_VERSION).toBe(manifest.version);
  });
});

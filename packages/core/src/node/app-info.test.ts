import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAppInfo } from "./app-info";

describe("readAppInfo", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "fuchsia-app-info-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it.each([
    ['{ "name": "billing", "version": "2.3.0" }', { name: "billing", version: "2.3.0" }],
    ['{ "name": "billing" }', { name: "billing", version: "1.0.0" }],
    ["{}", { name: "FuchsiaJS app", version: "1.0.0" }],
  ])("reads the package.json %s", (manifest, expected) => {
    writeFileSync(join(directory, "package.json"), manifest);

    expect(readAppInfo(directory)).toEqual(expected);
  });

  it("uses the defaults without a package.json", () => {
    expect(readAppInfo(directory)).toEqual({ name: "FuchsiaJS app", version: "1.0.0" });
  });

  it("names a package.json that is not JSON", () => {
    writeFileSync(join(directory, "package.json"), "{ name");

    expect(() => readAppInfo(directory)).toThrow(join(directory, "package.json"));
  });
});

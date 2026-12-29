import { describe, expect, it } from "vitest";
import { ImportAliases } from "./import-aliases";

describe("ImportAliases", () => {
  it.each([
    { specifier: "@/ordering/events.ts", sourcePath: "contexts/ordering/events.ts" },
    { specifier: "~/access/roles.ts", sourcePath: "access/roles.ts" },
  ])("translates $specifier in both directions", ({ specifier, sourcePath }) => {
    expect(ImportAliases.toSourcePath(specifier)).toBe(sourcePath);
    expect(ImportAliases.fromSourcePath(sourcePath)).toBe(specifier);
  });

  it.each(["./order.ts", "@scope/package", "fuchsiajs"])("leaves %s alone", (specifier) => {
    expect(ImportAliases.toSourcePath(specifier)).toBeNull();
  });
});

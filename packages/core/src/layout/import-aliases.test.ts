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

  it.each(["index.ts", "index.mts", "index.js", "index.mjs"])(
    "finds the %s that the name of a context stands for",
    (fileName) => {
      const sourceFile = `contexts/ordering/${fileName}`;

      expect(ImportAliases.toSourceFile("@/ordering", (path) => path === sourceFile)).toBe(sourceFile);
      expect(ImportAliases.fromSourcePath(sourceFile)).toBe("@/ordering");
    },
  );

  it("names the index.ts of a context that has none", () => {
    expect(ImportAliases.toSourceFile("@/ordering", () => false)).toBe("contexts/ordering/index.ts");
  });

  it("does not look for an index.ts behind the path of a file", () => {
    expect(ImportAliases.toSourceFile("@/ordering/events.ts", () => false)).toBe(
      "contexts/ordering/events.ts",
    );
  });

  it.each(["./order.ts", "@scope/package", "fuchsiajs"])("leaves %s alone", (specifier) => {
    expect(ImportAliases.toSourcePath(specifier)).toBeNull();
  });
});

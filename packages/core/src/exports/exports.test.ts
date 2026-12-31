import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SOURCE_DIR = resolve(__dirname, "..");
/** In the name of the test, because Vitest does not show a message for a snapshot in a file. */
const HOW_TO_UPDATE = "to change it on purpose, run: pnpm --filter fuchsiajs test exports -u";

const ENTRY_POINTS = [
  { entryPoint: "fuchsiajs", source: "index.ts", list: "fuchsiajs.txt" },
  { entryPoint: "fuchsiajs/runtime", source: "runtime/index.ts", list: "runtime.txt" },
  { entryPoint: "fuchsiajs/rules", source: "rules/index.ts", list: "rules.txt" },
  { entryPoint: "fuchsiajs/internal", source: "internal/index.ts", list: "internal.txt" },
];

describe("the entry points of fuchsiajs", () => {
  const exportsBySource = readExports(ENTRY_POINTS.map(({ source }) => source));

  it.each(ENTRY_POINTS)(`$entryPoint matches $list (${HOW_TO_UPDATE})`, async ({ source, list }) => {
    const names = exportsBySource.get(source) ?? [];

    await expect(`${names.join("\n")}\n`).toMatchFileSnapshot(list);
  });

  it("export each name only once", () => {
    const names = [...exportsBySource.values()].flat();

    const repeatedNames = names.filter((name, index) => names.indexOf(name) !== index);

    expect(repeatedNames).toEqual([]);
  });

  /** Reads them from the source, because types do not exist at run time. */
  function readExports(sources: readonly string[]): ReadonlyMap<string, readonly string[]> {
    const paths = sources.map((source) => resolve(SOURCE_DIR, source));
    const program = ts.createProgram(paths, {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noLib: true,
      types: [],
    });
    const checker = program.getTypeChecker();
    return new Map(
      sources.map((source, index) => {
        const file = program.getSourceFile(paths[index] ?? "");
        const module = file && checker.getSymbolAtLocation(file);
        const symbols = module ? checker.getExportsOfModule(module) : [];
        return [source, symbols.map((symbol) => describeExport(symbol, checker)).sort()];
      }),
    );
  }

  function describeExport(symbol: ts.Symbol, checker: ts.TypeChecker): string {
    const target =
      symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    return target.flags & ts.SymbolFlags.Value ? symbol.name : `type ${symbol.name}`;
  }
});

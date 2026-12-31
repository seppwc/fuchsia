import { basename, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** Exports each kind of definition without writing its type, as an app does. */
const PROJECT_DIR = resolve(__dirname, "../../test/fixtures/every-definition");

describe("the declarations of an app", () => {
  // Errors such as TS2742 and TS4023 mean that a type is missing from the exports of fuchsiajs.
  it("can be written with only the exported types", () => {
    const program = ts.createProgram(ts.sys.readDirectory(PROJECT_DIR, [".ts"]), {
      allowImportingTsExtensions: true,
      declaration: true,
      emitDeclarationOnly: true,
      lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: true,
      strict: true,
      target: ts.ScriptTarget.ES2022,
      types: [],
    });
    const written: string[] = [];

    const { diagnostics } = program.emit(undefined, (path) => written.push(basename(path)));

    const problems = [...ts.getPreEmitDiagnostics(program), ...diagnostics];
    expect(problems.map(describeProblem)).toEqual([]);
    expect(written.sort()).toEqual(["domain.d.ts", "operations.d.ts", "ports.d.ts", "runtime.d.ts"]);
  });

  function describeProblem({ file, start = 0, messageText }: ts.Diagnostic): string {
    const line = file ? file.getLineAndCharacterOfPosition(start).line + 1 : 0;
    return `${basename(file?.fileName ?? "")}:${line} ${ts.flattenDiagnosticMessageText(messageText, " ")}`;
  }
});

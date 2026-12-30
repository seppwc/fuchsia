import { statSync } from "node:fs";
import { join, normalize } from "node:path";
import {
  checkProgram,
  CONFIG_FILE,
  TYPESCRIPT_VERSION,
  type CheckedDiagnostic,
} from "@fuchsiajs/compiler";
import type ts from "typescript";

const SOURCE = "fuchsia";
/** TypeScript requires a number. Its own go up to five digits. */
const DIAGNOSTIC_CODE = 100_000;

interface CheckResult {
  readonly program: ts.Program;
  readonly configVersion: number | undefined;
  readonly diagnostics: readonly CheckedDiagnostic[];
  /** Why the rules could not run. */
  readonly failure?: string;
}

function toMinorVersion(version: string): string {
  return version.split(".").slice(0, 2).join(".");
}

function describe({ message, rule, fix, failsFrom }: CheckedDiagnostic): string {
  return [
    `${message} [${rule}]`,
    `Fix: ${fix}`,
    ...(failsFrom === undefined ? [] : [`This will fail from version ${failsFrom}.`]),
  ].join("\n");
}

/** Runs the rules on the program of an editor, once for each change. */
export class EditorDiagnostics {
  private lastResult: CheckResult | null = null;

  constructor(
    private readonly typescript: typeof ts,
    private readonly projectRoot: string,
  ) {}

  find(fileName: string, program: ts.Program | undefined): ts.Diagnostic[] {
    const sourceFile = program?.getSourceFile(fileName);
    if (!program || !sourceFile || sourceFile.isDeclarationFile) {
      return [];
    }
    const { diagnostics, failure } = this.check(program);
    if (failure !== undefined) {
      const text = `The rules of FuchsiaJS cannot run. ${failure}`;
      return [this.createDiagnostic(sourceFile, 0, 0, "warning", text)];
    }
    return diagnostics
      .filter(({ file }) => normalize(file) === normalize(fileName))
      .map((diagnostic) => this.toEditorDiagnostic(sourceFile, diagnostic));
  }

  private check(program: ts.Program): CheckResult {
    const configVersion = statSync(join(this.projectRoot, CONFIG_FILE), {
      throwIfNoEntry: false,
    })?.mtimeMs;
    if (
      this.lastResult?.program !== program ||
      this.lastResult.configVersion !== configVersion
    ) {
      this.lastResult = { program, configVersion, ...this.runRules(program) };
    }
    return this.lastResult;
  }

  /** Never throws, because that would also hide the type errors of the file. */
  private runRules(program: ts.Program): Pick<CheckResult, "diagnostics" | "failure"> {
    const { version } = this.typescript;
    // Minor versions number the kinds of syntax differently, so the rules would misread the code.
    if (toMinorVersion(version) !== toMinorVersion(TYPESCRIPT_VERSION)) {
      return {
        diagnostics: [],
        failure: `The editor uses TypeScript ${version}, but they need ${toMinorVersion(TYPESCRIPT_VERSION)}. Select the TypeScript version of your project in the editor.`,
      };
    }
    try {
      return { diagnostics: checkProgram(program, this.projectRoot) };
    } catch (error) {
      return { diagnostics: [], failure: error instanceof Error ? error.message : String(error) };
    }
  }

  private toEditorDiagnostic(
    sourceFile: ts.SourceFile,
    diagnostic: CheckedDiagnostic,
  ): ts.Diagnostic {
    const { line = 1, column = 1, endLine = line, endColumn = column, severity } = diagnostic;
    const start = sourceFile.getPositionOfLineAndCharacter(line - 1, column - 1);
    const end = sourceFile.getPositionOfLineAndCharacter(endLine - 1, endColumn - 1);
    return this.createDiagnostic(sourceFile, start, end, severity, describe(diagnostic));
  }

  private createDiagnostic(
    file: ts.SourceFile,
    start: number,
    end: number,
    severity: CheckedDiagnostic["severity"],
    messageText: string,
  ): ts.Diagnostic {
    const { Error: ErrorCategory, Warning } = this.typescript.DiagnosticCategory;
    return {
      file,
      start,
      length: end - start,
      category: severity === "error" ? ErrorCategory : Warning,
      code: DIAGNOSTIC_CODE,
      source: SOURCE,
      messageText,
    };
  }
}

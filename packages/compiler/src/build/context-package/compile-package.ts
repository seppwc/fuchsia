import ts from "typescript";
import { rewriteAliases } from "../rewrite-aliases";

export interface CompiledFile {
  readonly target: string;
  readonly code: string;
}

function assertNoErrors(program: ts.Program, files: readonly string[]): void {
  const errors = files.flatMap((file) => {
    const sourceFile = program.getSourceFile(file);
    return [
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
      ...program.getDeclarationDiagnostics(sourceFile),
    ];
  });
  const [error] = errors;
  if (error) {
    const line = error.file?.getLineAndCharacterOfPosition(error.start ?? 0).line ?? 0;
    const message = ts.flattenDiagnosticMessageText(error.messageText, "\n");
    throw new Error(`Could not compile "${error.file?.fileName}:${line + 1}": ${message}`);
  }
}

/**
 * Compiles modules to JavaScript with type declarations. Imports with an alias become relative
 * before TypeScript reads them, so neither the code nor the types of the package contain one.
 */
export function compilePackage(
  files: readonly string[],
  {
    sourceDir,
    outDir,
    compilerOptions,
  }: {
    readonly sourceDir: string;
    readonly outDir: string;
    readonly compilerOptions: ts.CompilerOptions;
  },
): CompiledFile[] {
  const options: ts.CompilerOptions = {
    ...compilerOptions,
    module: ts.ModuleKind.ESNext,
    rewriteRelativeImportExtensions: true,
    rootDir: sourceDir,
    outDir,
    noEmit: false,
    declaration: true,
    declarationDir: undefined,
    emitDeclarationOnly: false,
    declarationMap: false,
    sourceMap: false,
    inlineSourceMap: false,
    composite: false,
    incremental: false,
    tsBuildInfoFile: undefined,
    paths: undefined,
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const packaged = new Set(files);
  host.getSourceFile = (fileName, languageVersion) => {
    const source = readFile(fileName);
    return source === undefined
      ? undefined
      : ts.createSourceFile(
          fileName,
          packaged.has(fileName) ? rewriteAliases(source, fileName, sourceDir) : source,
          languageVersion,
        );
  };

  const program = ts.createProgram(files, options, host);
  assertNoErrors(program, files);

  const compiled: CompiledFile[] = [];
  program.emit(undefined, (target, code) => compiled.push({ target, code }));
  return compiled;
}

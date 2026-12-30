import { join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { createDefaultOptions, toRuleContext, type Diagnostic } from "../program";
import type { TeamRule } from "./rule";

/** Never created. In the current directory, so that the code can import installed packages. */
const TEST_PROJECT = ".fuchsia-rule-test";

function createHost(
  files: ReadonlyMap<string, string>,
  options: ts.CompilerOptions,
): ts.CompilerHost {
  const host = ts.createCompilerHost(options, true);
  return {
    ...host,
    fileExists: (path) => files.has(resolve(path)) || host.fileExists(path),
    readFile: (path) => files.get(resolve(path)) ?? host.readFile(path),
    directoryExists: (path) =>
      [...files.keys()].some((file) => file.startsWith(resolve(path) + sep)) ||
      ts.sys.directoryExists(path),
    getSourceFile(path, languageVersion, ...rest) {
      const content = files.get(resolve(path));
      return content === undefined
        ? host.getSourceFile(path, languageVersion, ...rest)
        : ts.createSourceFile(path, content, languageVersion, true);
    },
  };
}

/**
 * Runs a rule on a few files, given by their path in a project, such as
 * `src/contexts/ordering/events.ts`. Returns what it reports, with the same paths. Nothing is
 * written, and the files are not type-checked.
 */
export function testRule(
  rule: TeamRule,
  files: Readonly<Record<string, string>>,
): readonly Diagnostic[] {
  const projectRoot = resolve(TEST_PROJECT);
  const contents = new Map(
    Object.entries(files).map(([path, content]) => [join(projectRoot, path), content]),
  );
  const options = createDefaultOptions(projectRoot);
  const program = ts.createProgram([...contents.keys()], options, createHost(contents, options));

  return rule(toRuleContext(program, projectRoot, options)).map((diagnostic) => ({
    ...diagnostic,
    file: relative(projectRoot, diagnostic.file).split(sep).join("/"),
  }));
}

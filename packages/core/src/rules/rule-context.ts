import type ts from "typescript";

/**
 * The parsed project, as TypeScript describes it. Everything except `projectRoot` comes from the
 * TypeScript version in `@fuchsiajs/compiler`, and can change in any release.
 */
export interface RuleContext {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly projectRoot: string;
  readonly compilerOptions: ts.CompilerOptions;
  readonly sourceFiles: readonly ts.SourceFile[];
}

/** The functions of `fuchsiajs` that define something. */
export const DEFINITION_FUNCTIONS = Object.freeze([
  "adapter",
  "aggregate",
  "command",
  "contract",
  "entity",
  "event",
  "factory",
  "guard",
  "page",
  "query",
  "readPort",
  "repository",
  "saga",
  "step",
  "strategy",
  "subscriber",
  "value",
  "writePort",
] as const);

/** A function of `fuchsiajs` that defines something. */
export type DefinitionFunction = (typeof DEFINITION_FUNCTIONS)[number];

/** A place in the code of the project. */
export interface FoundCode {
  /** What to pass to `report()`. */
  readonly node: ts.Node;
  /** Relative to the project, with `/`, such as `src/contexts/ordering/events.ts`. */
  readonly path: string;
  /** The context that the file is in, or `null` outside of `src/contexts/`. */
  readonly context: string | null;
}

export interface FoundDefinition extends FoundCode {
  readonly kind: DefinitionFunction;
  /** The constant that it is assigned to, or `null` without one. */
  readonly name: string | null;
  /** The value of an option, such as `access`, or `null` if it is not written there. */
  option(name: string): ts.Node | null;
}

export interface FoundImport extends FoundCode {
  /** What is imported, as it is written. */
  readonly specifier: string;
}

export interface FoundGlobal extends FoundCode {
  /** The name of the global, such as `process`. */
  readonly name: string;
  /** What the code reads from it, such as `["env"]`. Empty if it uses the global itself. */
  readonly members: readonly string[];
}

/** Finds code by what it means, so that a rule does not have to walk the syntax tree. */
export interface CodeFinder {
  /** Finds calls such as `command()`, also under another name. Without `kinds`, finds all. */
  findDefinitions(...kinds: readonly DefinitionFunction[]): readonly FoundDefinition[];
  /** Finds imports of a package and its subpaths, or of one exact path. Without it, finds all. */
  findImports(specifier?: string): readonly FoundImport[];
  /** Finds uses of globals, such as `console`, also through `globalThis`. */
  findGlobals(...names: readonly string[]): readonly FoundGlobal[];
}

export interface RuleProblem {
  /** What is wrong. */
  readonly message: string;
  /** What to do instead. */
  readonly fix: string;
}

/** What the `check()` of a rule gets. */
export interface TeamRuleContext extends RuleContext, CodeFinder {
  /** Reports a problem at `node`, or at the start of a file for a `ts.SourceFile`. */
  report(node: ts.Node, problem: RuleProblem): void;
}

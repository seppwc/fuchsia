/** What each import alias stands for, relative to `src/`. The first match counts. */
const ALIASED_DIRS = [
  { prefix: "@/", dir: "contexts/" },
  { prefix: "~/", dir: "" },
] as const;
/** `@/ordering`, which stands for the `index.ts` of that context. */
const CONTEXT_SPECIFIER = /^@\/[^/]+$/;
const CONTEXT_INDEX_PATH = /^contexts\/([^/]+)\/(?:index(?:\.(?:ts|mts|js|mjs))?)?$/;
const INDEX_FILES = ["index.ts", "index.mts", "index.js", "index.mjs"] as const;

/** The short names for imports in a project: `@/` for `src/contexts/`, and `~/` for `src/`. */
export const ImportAliases = Object.freeze({
  /** The `paths` that `tsconfig.json` needs, relative to the project root. */
  tsconfigPaths: Object.freeze(
    Object.fromEntries(
      ALIASED_DIRS.map(({ prefix, dir }) => [`${prefix}*`, [`./src/${dir}*`]]),
    ),
  ) as Readonly<Record<string, string[]>>,

  /** Returns `contexts/ordering/events.ts` for `@/ordering/events.ts`, or `null` without an alias. */
  toSourcePath(specifier: string): string | null {
    const alias = ALIASED_DIRS.find(({ prefix }) => specifier.startsWith(prefix));
    return alias ? alias.dir + specifier.slice(alias.prefix.length) : null;
  },

  /**
   * Like `toSourcePath()`, but returns `contexts/ordering/index.ts` for `@/ordering`, because
   * Node.js cannot import a folder. `isFile` tells which paths, relative to `src/`, exist.
   */
  toSourceFile(specifier: string, isFile: (sourcePath: string) => boolean): string | null {
    const sourcePath = ImportAliases.toSourcePath(specifier);
    if (sourcePath === null || !CONTEXT_SPECIFIER.test(specifier)) {
      return sourcePath;
    }
    const existing = INDEX_FILES.find((fileName) => isFile(`${sourcePath}/${fileName}`));
    return `${sourcePath}/${existing ?? INDEX_FILES[0]}`;
  },

  /**
   * Returns `@/ordering/events.ts` for `contexts/ordering/events.ts`, a path relative to `src/`,
   * and `@/ordering` for the `index.ts` of that context.
   */
  fromSourcePath(sourcePath: string): string {
    const path = sourcePath.replace(/\\/g, "/");
    const context = CONTEXT_INDEX_PATH.exec(path)?.[1];
    if (context !== undefined) {
      return `@/${context}`;
    }
    const alias = ALIASED_DIRS.find(({ dir }) => path.startsWith(dir));
    return alias ? alias.prefix + path.slice(alias.dir.length) : path;
  },
});

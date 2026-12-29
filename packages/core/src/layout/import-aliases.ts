/** What each import alias stands for, relative to `src/`. The first match counts. */
const ALIASED_DIRS = [
  { prefix: "@/", dir: "contexts/" },
  { prefix: "~/", dir: "" },
] as const;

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

  /** Returns `@/ordering/events.ts` for `contexts/ordering/events.ts`, a path relative to `src/`. */
  fromSourcePath(sourcePath: string): string {
    const path = sourcePath.replace(/\\/g, "/");
    const alias = ALIASED_DIRS.find(({ dir }) => path.startsWith(dir));
    return alias ? alias.prefix + path.slice(alias.dir.length) : path;
  },
});

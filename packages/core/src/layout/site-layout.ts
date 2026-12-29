import {
  classifyEntry,
  kebabToCamel,
  misplaced,
  MODULE_FILE_PATTERN,
  NON_SOURCE_MODULE_PATTERN,
  normalizePath,
  stripProjectRoot,
  SUPPORT_FILE,
  type ContextFile,
} from "./layout";

const INDEX_SLUG = "index";
/** The first segment of URLs that the framework answers. */
const RESERVED_SLUGS: ReadonlySet<string> = new Set(["openapi", "public", "rpc"]);
const SLUG_PATTERN = /^[a-z][a-z0-9-]*$/;
const PAGE_FILE_PATTERN = /^([a-z][a-z0-9-]*)\.page\.(?:ts|mts|js|mjs)$/;
const SITE_FILE_PATTERN = /^src\/pages\//;

/** The pages in `src/pages/`, which belong to the site and not to a context. */
export const SiteLayout = Object.freeze({
  /** `path` is relative to `src/pages/`, such as `about.page.ts`. */
  classify(path: string): ContextFile {
    const normalized = normalizePath(path);
    if (!MODULE_FILE_PATTERN.test(normalized) || NON_SOURCE_MODULE_PATTERN.test(normalized)) {
      return SUPPORT_FILE;
    }
    // Subfolders hold components for `view`.
    if (normalized.includes("/") && !normalized.includes(".page.")) {
      return SUPPORT_FILE;
    }
    const slug = PAGE_FILE_PATTERN.exec(normalized)?.[1];
    if (slug !== undefined && RESERVED_SLUGS.has(slug)) {
      return misplaced(`"/${slug}" belongs to the framework. Choose another file name.`);
    }
    return classifyEntry("page", slug && kebabToCamel(slug), "<name>.page.ts");
  },

  /** The page at `/<slug>`, or `null` if there cannot be one. The slug of `/` is empty. */
  pageNameAt(slug: string): string | null {
    if (slug === "") {
      return INDEX_SLUG;
    }
    return SLUG_PATTERN.test(slug) && slug !== INDEX_SLUG ? kebabToCamel(slug) : null;
  },

  /** Whether a file is a module under `src/pages/`, and not a test. */
  isSiteFile(filePath: string, projectRoot?: string): boolean {
    const relativePath = stripProjectRoot(normalizePath(filePath), projectRoot);
    return (
      relativePath !== null &&
      SITE_FILE_PATTERN.test(relativePath) &&
      !NON_SOURCE_MODULE_PATTERN.test(relativePath)
    );
  },
});

import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolves a page's `template` to an absolute file path. A relative path is
 * resolved against the directory of `pageFile`, and is rejected without one.
 */
export function resolveTemplatePath(template: string | URL, pageFile?: string): string {
  if (template instanceof URL) {
    return fileURLToPath(template);
  }
  if (isAbsolute(template)) {
    return template;
  }
  if (pageFile === undefined) {
    throw new Error(
      `Template "${template}" must be an absolute path or a file: URL, such as new URL("./page.html", import.meta.url). Relative paths only work for pages loaded from a contexts directory.`,
    );
  }
  return resolve(dirname(pageFile), template);
}

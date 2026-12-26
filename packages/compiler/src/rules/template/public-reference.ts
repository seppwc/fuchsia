import { existsSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";

const PUBLIC_PREFIX = "/public/";
/** Matches the start of a URL that names its own host. */
const OTHER_SITE_PATTERN = /^\s*(?:https?:)?\/\//i;

export interface PublicReferenceProblem {
  readonly message: string;
  readonly fix: string;
}

/** Checks that a local `/public/` URL in a template is static and names an existing file. */
export function findPublicReferenceProblem(
  rawUrl: string,
  hasInterpolation: boolean,
  projectRoot: string,
): PublicReferenceProblem | null {
  const publicIndex = rawUrl.indexOf(PUBLIC_PREFIX);
  if (publicIndex === -1 || OTHER_SITE_PATTERN.test(rawUrl)) {
    return null;
  }

  if (hasInterpolation) {
    return {
      message: `Dynamic /public/ path "${rawUrl}" is not allowed in templates.`,
      fix: "Use a static /public/ file path without {{ ... }} interpolation.",
    };
  }

  const pathPart = rawUrl.slice(publicIndex + PUBLIC_PREFIX.length).split(/[?#]/, 1)[0]!;
  if (pathPart.length === 0) {
    return null;
  }

  const publicRoot = resolve(projectRoot, "public");
  const candidate = resolve(publicRoot, pathPart);
  const isOutside = relative(publicRoot, candidate).startsWith("..");
  if (!isOutside && existsSync(candidate) && statSync(candidate).isFile()) {
    return null;
  }
  return {
    message: `Template references missing /public/ file "${rawUrl.slice(publicIndex)}".`,
    fix: `Create the file at "public/${pathPart}" or update the template path.`,
  };
}

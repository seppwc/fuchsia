import { existsSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";

const PUBLIC_PREFIX = "/public/";
/** Matches the start of a URL that names its own host. */
const OTHER_SITE_PATTERN = /^\s*(?:https?:)?\/\//i;

const INTERPOLATION_START = "{{";
const SRCSET_ATTRIBUTES = new Set(["srcset", "imagesrcset"]);
/** A URL without its trailing commas, and then its descriptor, such as `2x`. */
const SRCSET_CANDIDATE_PATTERN = /[\s,]*(\S*[^\s,])(?:,+|[^,]*)/g;
const CSS_URL_PATTERN = /url\(\s*("|'|&quot;|&apos;|&#3[49];|)(.*?)\1\s*\)/gi;

export interface PublicReferenceProblem {
  readonly message: string;
  readonly fix: string;
}

function readUrls(attributeName: string, value: string): string[] {
  const name = attributeName.toLowerCase();
  if (SRCSET_ATTRIBUTES.has(name)) {
    return [...value.matchAll(SRCSET_CANDIDATE_PATTERN)].map(([, url]) => url!);
  }
  if (name === "style") {
    return [...value.matchAll(CSS_URL_PATTERN)].map(([, , url]) => url!);
  }
  return [value];
}

function findProblem(
  rawUrl: string,
  projectRoot: string,
): PublicReferenceProblem | null {
  const publicIndex = rawUrl.indexOf(PUBLIC_PREFIX);
  if (publicIndex === -1 || OTHER_SITE_PATTERN.test(rawUrl)) {
    return null;
  }

  if (rawUrl.includes(INTERPOLATION_START)) {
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

/** Checks that the local `/public/` URLs in an attribute are static and name existing files. */
export function findPublicReferenceProblems(
  attributeName: string,
  value: string,
  projectRoot: string,
): PublicReferenceProblem[] {
  return readUrls(attributeName, value)
    .map((url) => findProblem(url, projectRoot))
    .filter((problem) => problem !== null);
}

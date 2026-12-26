const LOCAL_ORIGIN = "http://localhost";

/**
 * Returns the path, query, and fragment of a URL on this site, or `null` if a
 * browser would resolve it to another one. Browsers read `/\host` and
 * `/<tab>/host` as `//host`, so the URL is parsed rather than matched.
 */
export function toLocalUrl(url: string): string | null {
  if (!URL.canParse(url, LOCAL_ORIGIN)) {
    return null;
  }
  const { origin, pathname, search, hash } = new URL(url, LOCAL_ORIGIN);
  // "/.//host" is on this site, but its path alone is not.
  if (origin !== LOCAL_ORIGIN || pathname.startsWith("//")) {
    return null;
  }
  return `${pathname}${search}${hash}`;
}

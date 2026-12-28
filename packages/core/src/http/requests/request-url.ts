/** Accepts the origin form (`/path`) and the absolute form that proxies send. */
export function parseRequestUrl(target: string): URL | null {
  const absoluteUrl = target.startsWith("/") ? `http://localhost${target}` : target;
  return URL.canParse(absoluteUrl) ? new URL(absoluteUrl) : null;
}

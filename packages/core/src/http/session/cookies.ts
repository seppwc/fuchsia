export function parseCookies(
  cookieHeader: string | string[] | undefined,
): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  const result: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    result[name] = value;
  }
  return result;
}

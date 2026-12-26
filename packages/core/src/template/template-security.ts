import type { TextPart } from "./template-ast";
import { TemplateError } from "./template-error";

export const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "poster",
  "data",
  "cite",
]);

export const FORBIDDEN_PROPERTY_NAMES = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);?/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);?/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&colon;/gi, ":");
}

export function isUnsafeUrl(value: string): boolean {
  const decoded = decodeBasicHtmlEntities(value);
  // eslint-disable-next-line no-control-regex
  const normalized = decoded.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html")
  );
}

/** Matches the start of a URL that names its own host. */
const OTHER_SITE_PATTERN = /^\s*(?:https?:)?\/\//i;

export function validateAttributeSecurity(
  attrName: string,
  rawValue: string | null,
  parts: readonly TextPart[] | null,
): void {
  const lowerName = attrName.toLowerCase();

  if (lowerName.startsWith("on")) {
    throw new TemplateError(`Unsafe inline event handler attribute "${attrName}" is not allowed.`);
  }

  if (rawValue === null || parts === null) {
    return;
  }

  const hasInterpolation = parts.some((part) => part.kind === "interpolation");
  if (
    hasInterpolation &&
    rawValue.includes("/public/") &&
    !OTHER_SITE_PATTERN.test(rawValue)
  ) {
    throw new TemplateError(
      `Dynamic /public/ path in "${attrName}" is not allowed: "${rawValue}".`,
    );
  }

  if (URL_ATTRIBUTES.has(lowerName)) {
    if (!hasInterpolation && isUnsafeUrl(rawValue)) {
      throw new TemplateError(`Unsafe URL scheme in "${attrName}" is not allowed: "${rawValue}".`);
    }
    const firstLiteral = parts[0];
    if (firstLiteral?.kind === "literal" && isUnsafeUrl(firstLiteral.value)) {
      throw new TemplateError(`Unsafe URL scheme in "${attrName}" is not allowed: "${rawValue}".`);
    }
  }
}

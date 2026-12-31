import { isDeepEqual } from "../schema/data-equality";

export function formatValue(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function describeMismatch(label: string, expected: unknown, actual: unknown): string | null {
  return isDeepEqual(actual, expected)
    ? null
    : `expected ${label} ${formatValue(expected)}, but got ${formatValue(actual)}`;
}


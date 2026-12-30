import type { CheckedDiagnostic } from "@fuchsiajs/compiler";

/** The lines about one problem, for a person to read. */
export function renderDiagnostic({
  file,
  line,
  column,
  rule,
  message,
  why,
  fix,
  severity,
  failsFrom,
}: CheckedDiagnostic): string {
  const location = line ? `:${line}:${column ?? 1}` : "";
  return [
    `${severity === "warning" ? "warning: " : ""}${file}${location} [${rule}] ${message}\n`,
    ...(why === undefined ? [] : [`  why: ${why}\n`]),
    `  fix: ${fix}\n`,
    ...(failsFrom === undefined ? [] : [`  This will fail from version ${failsFrom}.\n`]),
  ].join("");
}

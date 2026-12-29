import type { Diagnostic, Version } from "../program";

function parseVersion(version: string): number[] {
  return version.split(".").map(Number);
}

function hasReached(current: string, target: Version): boolean {
  const currentParts = parseVersion(current);
  const targetParts = parseVersion(target);
  const index = targetParts.findIndex((part, position) => part !== currentParts[position]);
  return index === -1 || currentParts[index]! > targetParts[index]!;
}

/** Turns a warning into a failure once `currentVersion` has reached its `failsFrom`. */
export function expireWarning(
  { failsFrom, ...failure }: Diagnostic,
  currentVersion: string,
): Diagnostic {
  return failsFrom === undefined || hasReached(currentVersion, failsFrom)
    ? failure
    : { ...failure, failsFrom };
}

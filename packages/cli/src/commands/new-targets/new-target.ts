import type { ScaffoldResult } from "./create-files";

/** One thing that `fuchsia new` can create. */
export interface NewTarget {
  /** The argument after `fuchsia new` that selects this target. */
  readonly kind: string;
  /** Creates it from the arguments after `kind`. */
  create(projectRoot: string, args: readonly string[]): ScaffoldResult;
}

const KEBAB_CASE_PATTERN = /^[a-z][a-z0-9-]*$/;

export function assertKebabCase(value: string, label: string): string {
  if (!KEBAB_CASE_PATTERN.test(value)) {
    throw new Error(
      `Invalid ${label} "${value}". Expected kebab-case matching /^[a-z][a-z0-9-]*$/.`,
    );
  }
  return value;
}

export function requireSingleArgument(
  args: readonly string[],
  usage: string,
): string {
  const [argument, ...rest] = args;
  if (!argument || rest.length > 0) {
    throw new Error(`Usage: fuchsia new ${usage}`);
  }
  return argument;
}

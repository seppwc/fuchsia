function readOption(
  args: readonly string[],
  flags: readonly string[],
): { readonly value: string | undefined } | undefined {
  const index = args.findIndex((arg) => flags.includes(arg));
  return index === -1 ? undefined : { value: args[index + 1] };
}

export function parsePort(args: readonly string[]): number | undefined {
  const option = readOption(args, ["--port", "-p"]);
  if (!option) {
    return undefined;
  }
  const port = Number(option.value);
  if (!option.value || !Number.isInteger(port) || port < 0) {
    throw new Error(
      `Invalid port "${option.value ?? ""}". Expected a non-negative integer.`,
    );
  }
  return port;
}

export function parseOut(args: readonly string[]): string | undefined {
  const option = readOption(args, ["--out"]);
  if (!option) {
    return undefined;
  }
  if (!option.value || option.value.startsWith("-")) {
    throw new Error('Missing path after "--out".');
  }
  return option.value;
}

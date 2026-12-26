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

export function parseUrl(args: readonly string[]): string | undefined {
  const option = readOption(args, ["--url"]);
  if (!option) {
    return undefined;
  }
  const { value = "" } = option;
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw new Error(
      `Invalid URL "${value}". Expected one such as http://127.0.0.1:3000/schema.`,
    );
  }
  return value;
}

/** Reads every `--header "<name>: <value>"`. */
export function parseHeaders(
  args: readonly string[],
): Readonly<Record<string, string>> {
  const headers = args.flatMap((arg, index) => {
    if (arg !== "--header") {
      return [];
    }
    const [, name, value] =
      /^([^:\s]+):\s*(.+)$/.exec(args[index + 1] ?? "") ?? [];
    if (name === undefined || value === undefined) {
      throw new Error('Invalid header. Expected --header "<name>: <value>".');
    }
    return [[name, value]];
  });
  return Object.fromEntries(headers) as Record<string, string>;
}

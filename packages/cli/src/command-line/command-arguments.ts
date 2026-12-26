interface OptionArgument {
  readonly flag: string;
  /** Not set if nothing follows the flag. */
  readonly value: string | undefined;
}

const HEADER_PATTERN = /^([^:\s]+):\s*(.+)$/;

/** What the user typed after the name of a command. */
export class CommandArguments {
  private constructor(
    readonly positionals: readonly string[],
    private readonly options: readonly OptionArgument[],
  ) {}

  /** `flags` are the options that the command accepts. Each of them takes a value. */
  static parse(
    args: readonly string[],
    flags: readonly string[],
  ): CommandArguments {
    const positionals: string[] = [];
    const options: OptionArgument[] = [];
    // Package managers can pass on the "--" of `pnpm dev -- --port 4000`.
    const remaining = args.filter((arg) => arg !== "--");
    for (let index = 0; index < remaining.length; index++) {
      const arg = remaining[index] ?? "";
      if (!arg.startsWith("-")) {
        positionals.push(arg);
        continue;
      }
      if (!flags.includes(arg)) {
        const hint =
          flags.length === 0
            ? "This command has no options."
            : `Expected one of: ${flags.join(", ")}.`;
        throw new Error(`Unknown option "${arg}". ${hint}`);
      }
      index++;
      options.push({ flag: arg, value: remaining[index] });
    }
    return new CommandArguments(positionals, options);
  }

  port(...flags: readonly string[]): number | undefined {
    const option = this.findOption(flags);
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

  path(flag: string): string | undefined {
    const option = this.findOption([flag]);
    if (!option) {
      return undefined;
    }
    if (!option.value || option.value.startsWith("-")) {
      throw new Error(`Missing path after "${flag}".`);
    }
    return option.value;
  }

  url(flag: string): string | undefined {
    const option = this.findOption([flag]);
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

  /** Reads a `"<name>: <value>"` from every use of the flag. */
  headers(flag: string): Readonly<Record<string, string>> {
    const headers = this.options
      .filter((option) => option.flag === flag)
      .map(({ value = "" }): [string, string] => {
        const [, name, content] = HEADER_PATTERN.exec(value) ?? [];
        if (name === undefined || content === undefined) {
          throw new Error(
            `Invalid header. Expected ${flag} "<name>: <value>".`,
          );
        }
        return [name, content];
      });
    return Object.fromEntries(headers);
  }

  private findOption(flags: readonly string[]): OptionArgument | undefined {
    return this.options.find(({ flag }) => flags.includes(flag));
  }
}

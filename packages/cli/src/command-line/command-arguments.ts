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
    private readonly switches: readonly string[],
  ) {}

  /**
   * `flags` are the options that the command accepts with a value, and
   * `acceptedSwitches` those without one.
   */
  static parse(
    args: readonly string[],
    flags: readonly string[],
    acceptedSwitches: readonly string[] = [],
  ): CommandArguments {
    const accepted = [...flags, ...acceptedSwitches];
    const positionals: string[] = [];
    const options: OptionArgument[] = [];
    const switches: string[] = [];
    // Package managers can pass on the "--" of `pnpm dev -- --port 4000`.
    const remaining = args.filter((arg) => arg !== "--");
    for (let index = 0; index < remaining.length; index++) {
      const arg = remaining[index] ?? "";
      if (!arg.startsWith("-")) {
        positionals.push(arg);
        continue;
      }
      if (acceptedSwitches.includes(arg)) {
        switches.push(arg);
        continue;
      }
      if (!flags.includes(arg)) {
        const hint =
          accepted.length === 0
            ? "This command has no options."
            : `Expected one of: ${accepted.join(", ")}.`;
        throw new Error(`Unknown option "${arg}". ${hint}`);
      }
      index++;
      options.push({ flag: arg, value: remaining[index] });
    }
    return new CommandArguments(positionals, options, switches);
  }

  hasSwitch(name: string): boolean {
    return this.switches.includes(name);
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
    return this.text(flag, "path");
  }

  name(flag: string): string | undefined {
    return this.text(flag, "name");
  }

  url(flag: string): string | undefined {
    const option = this.findOption([flag]);
    if (!option) {
      return undefined;
    }
    const { value = "" } = option;
    if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
      throw new Error(
        `Invalid URL "${value}". Expected one such as http://127.0.0.1:3000/openapi.json.`,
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

  private text(flag: string, expected: "path" | "name"): string | undefined {
    const option = this.findOption([flag]);
    if (!option) {
      return undefined;
    }
    if (!option.value || option.value.startsWith("-")) {
      throw new Error(`Missing ${expected} after "${flag}".`);
    }
    return option.value;
  }

  private findOption(flags: readonly string[]): OptionArgument | undefined {
    return this.options.find(({ flag }) => flags.includes(flag));
  }
}

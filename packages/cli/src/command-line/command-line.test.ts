import { describe, expect, it } from "vitest";
import type { CliCommand, CommandContext } from "./cli-command";
import { CommandLine } from "./command-line";

describe("CommandLine", () => {
  it.each(["greet", "-g"])(
    "runs the command named %s with the arguments after it",
    async (name) => {
      const { context, output } = createContext();
      const commandLine = new CommandLine("1.2.3", [
        createCommand("build", 0),
        createCommand("greet", 3),
      ]);

      const exitCode = await commandLine.run([name, "Ada", "--loud"], context);

      expect(exitCode).toBe(3);
      expect(output.stdout).toBe("greet Ada --loud");
    },
  );

  it.each([[[]], [["--help"]], [["-h"]]])(
    "prints the usage of every command for %j",
    async (argv) => {
      const { context, output } = createContext();
      const commandLine = new CommandLine("1.2.3", [
        createCommand("build", 0),
        createCommand("greet", 0),
      ]);

      const exitCode = await commandLine.run(argv, context);

      expect(exitCode).toBe(0);
      expect(output.stdout).toBe(`fuchsia v1.2.3

Usage:
  fuchsia build <name>
  fuchsia greet <name>
  fuchsia --help
`);
    },
  );

  it("fails with the help for an unknown command", async () => {
    const { context, output } = createContext();
    const commandLine = new CommandLine("1.2.3", [createCommand("build", 0)]);

    const exitCode = await commandLine.run(["biuld"], context);

    expect(exitCode).toBe(1);
    expect(output.stderr).toBe("Unknown command: biuld\n");
    expect(output.stdout).toContain("fuchsia build <name>");
  });

  function createCommand(name: string, exitCode: number): CliCommand {
    return {
      names: [name, `-${name.charAt(0)}`],
      usage: [`${name} <name>`],
      async run(args, { stdout }) {
        stdout.write([name, ...args].join(" "));
        return exitCode;
      },
    };
  }

  function createContext(): {
    context: CommandContext;
    output: { stdout: string; stderr: string };
  } {
    const output = { stdout: "", stderr: "" };
    const context = {
      projectRoot: "/project",
      stdout: { write: (text: string) => (output.stdout += text) },
      stderr: { write: (text: string) => (output.stderr += text) },
    };
    return { context, output };
  }
});

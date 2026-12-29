import { describe, expect, it } from "vitest";
import { CommandArguments } from "./command-arguments";

describe("CommandArguments", () => {
  it("separates the options from the other arguments", () => {
    const args = CommandArguments.parse(
      ["app", "--out", "dist", "desk"],
      ["--out"],
    );

    expect(args.positionals).toEqual(["app", "desk"]);
    expect(args.path("--out")).toBe("dist");
  });

  it.each([
    [
      ["--prot", "4000"],
      ["--port", "-p"],
      'Unknown option "--prot". Expected one of: --port, -p.',
    ],
    [["--port=4000"], ["--port"], 'Unknown option "--port=4000".'],
    [["--fix"], [], 'Unknown option "--fix". This command has no options.'],
  ])("rejects %j when the options are %j", (args, flags, message) => {
    expect(() => CommandArguments.parse(args, flags)).toThrow(message);
  });

  it("reads a switch without taking the argument after it as its value", () => {
    const args = CommandArguments.parse(["--json", "app"], [], ["--json"]);

    expect(args.hasSwitch("--json")).toBe(true);
    expect(args.positionals).toEqual(["app"]);
  });

  it("does not have a switch that was not typed", () => {
    const args = CommandArguments.parse(["app"], [], ["--json"]);

    expect(args.hasSwitch("--json")).toBe(false);
  });

  it("names the switches when it rejects an option", () => {
    expect(() =>
      CommandArguments.parse(["--jsn"], ["--out"], ["--json"]),
    ).toThrow('Unknown option "--jsn". Expected one of: --out, --json.');
  });

  it('skips the "--" that a package manager passes on', () => {
    const args = CommandArguments.parse(["--", "--port", "4000"], ["--port"]);

    expect(args.port("--port")).toBe(4000);
    expect(args.positionals).toEqual([]);
  });

  it.each([
    [["--port", "4000"], 4000],
    [["-p", "0"], 0],
    [[], undefined],
  ])("reads the port from %j", (args, port) => {
    expect(
      CommandArguments.parse(args, ["--port", "-p"]).port("--port", "-p"),
    ).toBe(port);
  });

  it.each([
    [["--port"]],
    [["--port", "http"]],
    [["--port", "1.5"]],
    [["--port", "-1"]],
  ])("rejects the port in %j", (args) => {
    const parsed = CommandArguments.parse(args, ["--port"]);

    expect(() => parsed.port("--port")).toThrow(
      "Expected a non-negative integer.",
    );
  });

  it.each([[["--out"]], [["--out", "--port"]]])(
    "rejects the path in %j",
    (args) => {
      const parsed = CommandArguments.parse(args, ["--out"]);

      expect(() => parsed.path("--out")).toThrow('Missing path after "--out".');
    },
  );

  it("reads the URL", () => {
    const args = CommandArguments.parse(
      ["--url", "http://127.0.0.1:3000/openapi.json"],
      ["--url"],
    );

    expect(args.url("--url")).toBe("http://127.0.0.1:3000/openapi.json");
  });

  it.each([
    [["--url"]],
    [["--url", "localhost:3000/openapi.json"]],
    [["--url", "/openapi.json"]],
  ])("rejects the URL in %j", (args) => {
    const parsed = CommandArguments.parse(args, ["--url"]);

    expect(() => parsed.url("--url")).toThrow("Invalid URL");
  });

  it("reads every header, and keeps the colons in its value", () => {
    const args = CommandArguments.parse(
      ["--header", "x-actor: staff", "--header", "x-time:10:30"],
      ["--header"],
    );

    expect(args.headers("--header")).toEqual({
      "x-actor": "staff",
      "x-time": "10:30",
    });
  });

  it.each([
    [["--header"]],
    [["--header", "secret"]],
    [["--header", "x-actor:"]],
  ])("rejects the header in %j", (args) => {
    const parsed = CommandArguments.parse(args, ["--header"]);

    expect(() => parsed.headers("--header")).toThrow("Invalid header.");
  });
});

import { describe, expect, it } from "vitest";
import { parseHeaders, parseOut, parsePort, parseUrl } from "./options";

describe("command options", () => {
  it.each([
    [["--port", "4000"], 4000],
    [["-p", "0"], 0],
    [["--other"], undefined],
  ])("reads the port from %j", (args, port) => {
    expect(parsePort(args)).toBe(port);
  });

  it.each([
    [["--port"]],
    [["--port", "http"]],
    [["--port", "1.5"]],
    [["--port", "-1"]],
  ])("rejects the port in %j", (args) => {
    expect(() => parsePort(args)).toThrow("Expected a non-negative integer.");
  });

  it.each([
    [["--out", "web/api.ts"], "web/api.ts"],
    [[], undefined],
  ])("reads the output path from %j", (args, path) => {
    expect(parseOut(args)).toBe(path);
  });

  it.each([[["--out"]], [["--out", "--port"]]])(
    "rejects the output path in %j",
    (args) => {
      expect(() => parseOut(args)).toThrow('Missing path after "--out".');
    },
  );

  it("reads the URL", () => {
    expect(parseUrl(["--url", "http://127.0.0.1:3000/schema"])).toBe(
      "http://127.0.0.1:3000/schema",
    );
  });

  it.each([
    [["--url"]],
    [["--url", "localhost:3000/schema"]],
    [["--url", "/schema"]],
  ])("rejects the URL in %j", (args) => {
    expect(() => parseUrl(args)).toThrow("Invalid URL");
  });

  it("reads every header, and keeps the colons in its value", () => {
    const headers = parseHeaders([
      "--header",
      "x-actor: staff",
      "--header",
      "x-time:10:30",
    ]);

    expect(headers).toEqual({ "x-actor": "staff", "x-time": "10:30" });
  });

  it.each([
    [["--header"]],
    [["--header", "secret"]],
    [["--header", "x-actor:"]],
  ])("rejects the header in %j", (args) => {
    expect(() => parseHeaders(args)).toThrow("Invalid header.");
  });
});

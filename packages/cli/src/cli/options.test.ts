import { describe, expect, it } from "vitest";
import { parseOut, parsePort } from "./options";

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
});

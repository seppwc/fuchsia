import { describe, expect, it } from "vitest";
import { VERSION } from "./index";

describe("@fuchsiajs/core", () => {
  it("exports package version", () => {
    expect(VERSION).toBe("0.0.1");
  });
});

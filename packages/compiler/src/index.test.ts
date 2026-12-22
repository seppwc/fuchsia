import { describe, expect, it } from "vitest";
import { COMPILER_VERSION } from "./index";

describe("@fuchsiajs/compiler", () => {
  it("exports compiler version", () => {
    expect(COMPILER_VERSION).toBe("0.0.1");
  });
});

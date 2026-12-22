import { describe, expect, it } from "vitest";
import { CLI_VERSION } from "./index";

describe("@fuchsiajs/cli", () => {
  it("exports cli version", () => {
    expect(CLI_VERSION).toBe("0.0.1");
  });
});

import { describe, expect, it } from "vitest";
import { expireWarning } from "./warnings";

const PROBLEM = { file: "orders.ts", rule: "example-rule", message: "Wrong.", fix: "Fix it." };

describe("expireWarning", () => {
  it.each(["1.4.0", "1.10.3", "0.1.0"])("keeps a warning for 2.0.0 in %s", (version) => {
    const diagnostic = expireWarning({ ...PROBLEM, failsFrom: "2.0.0" }, version);

    expect(diagnostic).toEqual({ ...PROBLEM, failsFrom: "2.0.0" });
  });

  it.each(["2.0.0", "2.0.1", "2.1.0", "10.0.0"])(
    "makes a warning for 2.0.0 a failure in %s",
    (version) => {
      const diagnostic = expireWarning({ ...PROBLEM, failsFrom: "2.0.0" }, version);

      expect(diagnostic).toEqual(PROBLEM);
    },
  );
});

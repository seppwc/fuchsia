import { describe, expect, it } from "vitest";
import { isTeamRule, rule } from "./index";

describe("rule", () => {
  it("defines a rule that can be told from other exports", () => {
    const check = () => {};

    const noMoment = rule("acme/no-moment", { why: "We use Temporal.", check });

    expect(noMoment).toEqual({ kind: "rule", name: "acme/no-moment", why: "We use Temporal.", check });
    expect([noMoment, check, null, { kind: "adapter" }].map(isTeamRule)).toEqual([true, false, false, false]);
  });

  it.each([
    ["no-team", "Because.", 'Invalid rule name "no-team"'],
    ["Acme/rule", "Because.", 'Invalid rule name "Acme/rule"'],
    ["acme/rule", " ", 'Rule "acme/rule" needs a "why".'],
  ])("rejects the name %o with the reason %o", (name, why, message) => {
    expect(() => rule(name as "acme/rule", { why, check: () => {} })).toThrow(message);
  });
});

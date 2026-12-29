import { describe, expect, it } from "vitest";
import { query, t } from "../../index";
import { parseSearchParamsInput } from "./query-input";

describe("query string input", () => {
  it("converts numbers and literals to the type of their field", () => {
    const input = t.object({
      ratio: t.number(),
      version: t.literal(2),
      exact: t.optional(t.literal(true)),
      code: t.literal("7"),
      weights: t.array(t.number()),
    });
    const searchParams = new URLSearchParams(
      "ratio=0.5&version=2&exact=true&code=7&weights=1.5&weights=2",
    );

    const parsed = parseSearchParamsInput(searchParams, input.toIr());

    expect(parsed).toEqual({ ratio: 0.5, version: 2, exact: true, code: "7", weights: [1.5, 2] });
  });

  it.each([
    { label: "numbers and literals", field: t.array(t.number()), fits: true },
    { label: "a literal", field: t.literal("a"), fits: true },
    { label: "a record", field: t.record(t.string()), fits: false },
  ])("knows whether $label fits in a URL", ({ field, fits }) => {
    const define = () =>
      query({
        access: "public",
        schema: {
          input: t.object({ field }),
          output: t.object({}),
          errors: {},
        },
        uses: {},
        run: ({ ok }) => ok({}),
        examples: [{ name: "invalid", input: {} as never, expect: { error: "invalidInput" } }],
      });

    if (fits) {
      expect(define).not.toThrow();
    } else {
      expect(define).toThrow(/field/);
    }
  });
});

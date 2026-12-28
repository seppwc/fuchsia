import { describe, expect, it } from "vitest";
import { t } from "../../schema/t";
import { createFail } from "./failures";

describe("createFail()", () => {
  it("builds a t.void() error without an argument or data in JSON", () => {
    const fail = createFail({ orderNotFound: t.void() });

    const failure = fail.orderNotFound();

    expect(JSON.stringify(failure)).toBe('{"ok":false,"error":"orderNotFound"}');
  });

  it("rejects data for a t.void() error", () => {
    const fail = createFail({ orderNotFound: t.void() });

    // @ts-expect-error A t.void() error takes no argument.
    expect(() => fail.orderNotFound({ id: "ord_1" })).toThrow("Expected no value");
  });

  it("still requires the data of an error that has some", () => {
    const fail = createFail({ soldOut: t.object({ left: t.int() }) });

    // @ts-expect-error The data is missing.
    expect(() => fail.soldOut()).toThrow("Expected object");
  });
});

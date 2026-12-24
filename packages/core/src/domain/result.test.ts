import { describe, expect, it } from "vitest";
import { err, isErr, isOk, ok } from "./result";

describe("Result", () => {
  it("recognizes genuine ok() instances via isOk() and rejects forged objects", () => {
    const genuine = ok(42);
    const forged = { ok: true, value: 42 };

    expect(isOk(genuine)).toBe(true);
    expect(isOk(forged)).toBe(false);
    expect(isErr(genuine)).toBe(false);
  });

  it("recognizes genuine err() instances via isErr() and rejects forged objects", () => {
    const genuine = err("notFound", { id: "ord_1" });
    const forged = { ok: false, error: "notFound", data: { id: "ord_1" } };

    expect(isErr(genuine)).toBe(true);
    expect(isErr(forged)).toBe(false);
    expect(isOk(genuine)).toBe(false);
  });

  it("produces plain JSON-serializable objects without extra runtime properties", () => {
    const success = ok({ count: 1 });
    const failure = err("invalid", { reason: "empty" });

    expect(Object.keys(success)).toEqual(["ok", "value"]);
    expect(Object.keys(failure)).toEqual(["ok", "error", "data"]);
    expect(JSON.parse(JSON.stringify(success))).toEqual({ ok: true, value: { count: 1 } });
    expect(JSON.parse(JSON.stringify(failure))).toEqual({
      ok: false,
      error: "invalid",
      data: { reason: "empty" },
    });
  });
});

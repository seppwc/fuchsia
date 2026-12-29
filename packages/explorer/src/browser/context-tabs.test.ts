import { describe, expect, it } from "vitest";
import { indexAfterKey } from "./context-tabs";

describe("indexAfterKey", () => {
  it.each([
    ["ArrowRight", 0, 1],
    ["ArrowRight", 2, 0],
    ["ArrowLeft", 1, 0],
    ["ArrowLeft", 0, 2],
    ["Home", 2, 0],
    ["End", 0, 2],
    ["Enter", 1, null],
  ])("moves with %s from tab %i of 3 to %s", (key, index, expected) => {
    expect(indexAfterKey(key, index, 3)).toBe(expected);
  });
});

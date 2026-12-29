import { describe, expect, it } from "vitest";
import { createSample } from "./sample-input";

describe("createSample", () => {
  it("fills in the required fields", () => {
    const sample = createSample(
      {
        type: "object",
        properties: {
          subject: { type: "string" },
          quantity: { type: "integer", minimum: 1 },
          ratio: { type: "number" },
          isUrgent: { type: "boolean" },
          size: { type: "string", enum: ["s", "m"] },
          version: { const: 2 },
          dueAt: { type: "string", format: "date-time" },
          tags: { type: "array", items: { type: "string" } },
          cursor: { anyOf: [{ type: "string" }, { type: "null" }] },
          note: { type: "string" },
        },
        required: [
          "subject",
          "quantity",
          "ratio",
          "isUrgent",
          "size",
          "version",
          "dueAt",
          "tags",
          "cursor",
        ],
      },
      new Date("2026-12-29T10:00:00.000Z"),
    );

    expect(sample).toEqual({
      subject: "",
      quantity: 1,
      ratio: 0,
      isUrgent: false,
      size: "s",
      version: 2,
      dueAt: "2026-12-29T10:00:00.000Z",
      tags: [],
      cursor: "",
    });
  });
});

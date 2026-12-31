import { describe, expect, expectTypeOf, it } from "vitest";
import { t } from "../../schema/t";
import { aggregate } from "../aggregates/aggregate";
import { entity, EntityValidationError } from "./entity";

const OrderLine = entity(
  "OrderLine",
  t.object({ id: t.string(), priceCents: t.int(), quantity: t.int().min(1) }),
  {
    changeQuantity: ({ update }, quantity: number) => update({ quantity }),
    totalCents: ({ entity: line }) => line.priceCents * line.quantity,
  },
);

describe("entity()", () => {
  it("returns a changed copy with the same id", () => {
    const line = OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 1 });

    const changed = line.changeQuantity(3);

    expect(changed).toEqual({ id: "lin_1", priceCents: 250, quantity: 3 });
    expect(changed.totalCents()).toBe(750);
    expect(line.quantity).toBe(1);
  });

  it("keeps the id when a method tries to change it", () => {
    const Tag = entity("Tag", t.object({ id: t.string(), label: t.string() }), {
      copyFrom: ({ update }, other: { id: string; label: string }) => update({ ...other }),
    });

    const changed = Tag.create({ id: "tag_1", label: "old" }).copyFrom({ id: "tag_2", label: "new" });

    expect(changed).toEqual({ id: "tag_1", label: "new" });
  });

  it("throws EntityValidationError for invalid data, also from a method", () => {
    const line = OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 1 });

    expect(() => OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 0 })).toThrow(
      EntityValidationError,
    );
    expect(() => line.changeQuantity(0)).toThrow(EntityValidationError);
  });

  it("applies a refinement to what methods return", () => {
    const SmallLine = OrderLine.refine(({ quantity }) => quantity <= 10, "At most 10 pieces.");
    const line = SmallLine.create({ id: "lin_1", priceCents: 250, quantity: 10 });

    expect(() => line.changeQuantity(11)).toThrow("Invalid OrderLine: At most 10 pieces.");
  });

  it("finds, replaces, and removes by id without changing the list", () => {
    const first = OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 1 });
    const second = OrderLine.create({ id: "lin_2", priceCents: 100, quantity: 1 });
    const lines = [first, second];

    expect(OrderLine.find(lines, "lin_2")).toBe(second);
    expect(OrderLine.find(lines, "lin_3")).toBeUndefined();
    expect(OrderLine.replace(lines, first.changeQuantity(5))).toEqual([
      { id: "lin_1", priceCents: 250, quantity: 5 },
      second,
    ]);
    expect(OrderLine.remove(lines, "lin_1")).toEqual([second]);
    expect(lines).toEqual([first, second]);
  });

  it("throws when the entity to replace or remove is not in the list", () => {
    const line = OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 1 });

    expect(() => OrderLine.replace([], line)).toThrow('no OrderLine with id "lin_1"');
    expect(() => OrderLine.remove([], "lin_1")).toThrow('no OrderLine with id "lin_1"');
  });

  it("rejects a list in which two entities have the same id", () => {
    const line = { id: "lin_1", priceCents: 250, quantity: 1 };

    const result = OrderLine.list.parse([line, { ...line, quantity: 2 }]);

    expect(result).toEqual({
      ok: false,
      issues: [{ path: [1, "id"], code: "duplicate_id", message: 'Duplicate id "lin_1"' }],
    });
  });

  it("is changed through the actions of its aggregate", () => {
    const Order = aggregate("Order", {
      state: t.object({ id: t.string(), lines: OrderLine.list }),
      errors: { lineNotFound: t.object({ lineId: t.string() }) },
      actions: {
        changeQuantity({ state, fail }, lineId: string, quantity: number) {
          const line = OrderLine.find(state.lines, lineId);
          if (!line) return fail.lineNotFound({ lineId });
          return { ...state, lines: OrderLine.replace(state.lines, line.changeQuantity(quantity)) };
        },
      },
    });
    const order = Order.create({
      id: "ord_1",
      lines: [{ id: "lin_1", priceCents: 250, quantity: 1 }],
    });

    expect(order.changeQuantity("lin_2", 3).ok).toBe(false);
    expect(order.changeQuantity("lin_1", 3).ok).toBe(true);
    expect(order.state.lines[0]?.totalCents()).toBe(750);
  });

  it("rejects a method with the name of a field", () => {
    expect(() =>
      entity("Tag", t.object({ id: t.string(), label: t.string() }), { label: () => "" }),
    ).toThrow('Entity "Tag" has both a field and a method named "label"');
  });

  it("types methods, and requires an id", () => {
    const TagSchema = t.object({ id: t.string(), label: t.string() });
    const line = OrderLine.create({ id: "lin_1", priceCents: 250, quantity: 1 });

    expectTypeOf(line.changeQuantity(2)).toEqualTypeOf<typeof line>();
    expectTypeOf(line.totalCents()).toEqualTypeOf<number>();
    // @ts-expect-error The schema has no `id`.
    entity("Tag", t.object({ label: t.string() }));
    // @ts-expect-error `update` cannot change the `id`.
    entity("Tag", TagSchema, { move: ({ update }) => update({ id: "tag_2" }) });
  });
  it("has no equals(), because an entity is the same when its id is", () => {
    const Line = entity("Line", t.object({ id: t.string(), quantity: t.int() }));

    expect(Line.create({ id: "l1", quantity: 1 })).not.toHaveProperty("equals");
  });

});

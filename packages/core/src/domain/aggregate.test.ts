import { describe, expect, it } from "vitest";
import { t } from "../schema/t";
import { aggregate, AggregateValidationError, drainEvents } from "./aggregate";
import { event } from "./event";

describe("aggregate()", () => {
  it("creates version 0 aggregate and rehydrates loaded aggregate with expected version", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {},
      actions: {},
    });

    const created = Order.create({ id: "ord_1", status: "draft" });
    const rehydrated = Order.rehydrate({ id: "ord_1", status: "placed" }, 4);

    expect(created).toEqual({
      state: { id: "ord_1", status: "draft" },
      version: 0,
    });
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.state)).toBe(true);
    expect(rehydrated).toEqual({
      state: { id: "ord_1", status: "placed" },
      version: 4,
    });
    expect(() => Order.create({ id: "ord_2", status: "unknown" })).toThrow(
      AggregateValidationError,
    );
  });

  it("executes actions returning { ok: true, value } and queues emitted events", () => {
    const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
        total: t.int().min(0),
      }),
      errors: {},
      actions: {
        place({ state, emit }, nextTotal: number) {
          emit(OrderPlaced.create({ orderId: state.id }));
          return { ...state, status: "placed" as const, total: nextTotal };
        },
      },
    });

    const draft = Order.create({ id: "ord_1", status: "draft", total: 0 });
    const result = Order.place(draft, 2500);

    expect(result).toEqual({
      ok: true,
      value: {
        state: { id: "ord_1", status: "placed", total: 2500 },
        version: 0,
      },
    });
    expect(draft.state.status).toBe("draft");
    expect(drainEvents(draft)).toEqual([]);
    if (!result.ok) {
      throw new Error("Expected ok result");
    }
    expect(drainEvents(result.value)).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_1" } },
    ]);
    expect(drainEvents(result.value)).toEqual([]);
  });

  it("returns { ok: false, error, data } via fail without mutating prior handle", () => {
    const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {
        alreadyPlaced: t.object({ id: t.string() }),
      },
      actions: {
        place({ state, fail, emit }) {
          emit(OrderPlaced.create({ orderId: state.id }));
          if (state.status === "placed") {
            return fail("alreadyPlaced", { id: state.id });
          }
          return { ...state, status: "placed" as const };
        },
      },
    });

    const placed = Order.rehydrate({ id: "ord_1", status: "placed" }, 2);
    const result = Order.place(placed);

    expect(result).toEqual({
      ok: false,
      error: "alreadyPlaced",
      data: { id: "ord_1" },
    });
    expect(placed.state).toEqual({ id: "ord_1", status: "placed" });
    expect(placed.version).toBe(2);
    expect(drainEvents(placed)).toEqual([]);
  });

  it("rejects invalid state via invariants and supports errors.pick()", () => {
    const emptyOrderSchema = t.object({});
    const alreadyPlacedSchema = t.object({ id: t.string() });
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
        items: t.array(t.string()),
      }),
      errors: {
        emptyOrder: emptyOrderSchema,
        alreadyPlaced: alreadyPlacedSchema,
      },
      invariants: [
        {
          check: (state) => state.status !== "placed" || state.items.length > 0,
          message: "placed order must have items",
        },
      ],
      actions: {
        forcePlace({ state }) {
          return { ...state, status: "placed" as const };
        },
      },
    });

    const draft = Order.create({ id: "ord_1", status: "draft", items: [] });
    const picked = Order.errors.pick("alreadyPlaced");

    expect(() =>
      Order.create({ id: "ord_2", status: "placed", items: [] }),
    ).toThrow("Invalid Order: placed order must have items");
    expect(() => Order.forcePlace(draft)).toThrow("Invalid Order: placed order must have items");
    expect(Object.keys(picked)).toEqual(["alreadyPlaced"]);
    expect(picked.alreadyPlaced).toBe(alreadyPlacedSchema);
  });
});

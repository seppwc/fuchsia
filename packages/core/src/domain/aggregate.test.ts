import { describe, expect, it } from "vitest";
import { t } from "../schema/t";
import { aggregate, AggregateValidationError, drainEvents } from "./aggregate";
import { event } from "./event";
import { err, isOk } from "./result";

describe("aggregate()", () => {
  it("creates a frozen version 0 aggregate", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {},
      actions: {},
    });

    const created = Order.create({ id: "ord_1", status: "draft" });

    expect(created).toEqual({
      state: { id: "ord_1", status: "draft" },
      version: 0,
    });
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.state)).toBe(true);
  });

  it("rehydrates a loaded aggregate with the given version", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {},
      actions: {},
    });

    const rehydrated = Order.rehydrate({ id: "ord_1", status: "placed" }, 4);

    expect(rehydrated).toEqual({
      state: { id: "ord_1", status: "placed" },
      version: 4,
    });
  });

  it("throws AggregateValidationError when rehydrating invalid state", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {},
      actions: {},
    });

    expect(() => Order.rehydrate({ id: "ord_2", status: "unknown" }, 0)).toThrow(
      AggregateValidationError,
    );
  });

  it.each([-1, 1.5, Number.NaN])(
    "throws AggregateValidationError when rehydrating with invalid version %s",
    (version) => {
      const Order = aggregate("Order", {
        state: t.object({
          id: t.string(),
          status: t.enum(["draft", "placed"]),
        }),
        errors: {},
        actions: {},
      });

      expect(() => Order.rehydrate({ id: "ord_1", status: "draft" }, version)).toThrow(
        "Expected non-negative integer version",
      );
    },
  );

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
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(drainEvents(result.value)).toEqual([
        { type: "OrderPlaced", payload: { orderId: "ord_1" } },
      ]);
      expect(drainEvents(result.value)).toEqual([]);
    }
  });

  it("returns { ok: false, error, data } via fail() without mutating prior handle", () => {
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

  it("supports fail.<errorName>() helper syntax", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {
        alreadyPlaced: t.object({ id: t.string() }),
      },
      actions: {
        place({ state, fail }) {
          if (state.status === "placed") {
            return fail.alreadyPlaced({ id: state.id });
          }
          return { ...state, status: "placed" as const };
        },
      },
    });
    const placed = Order.rehydrate({ id: "ord_1", status: "placed" }, 1);

    const result = Order.place(placed);

    expect(result).toEqual({
      ok: false,
      error: "alreadyPlaced",
      data: { id: "ord_1" },
    });
  });

  it("treats direct err() return identically to fail() in actions", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
      }),
      errors: {
        alreadyPlaced: t.object({ id: t.string() }),
      },
      actions: {
        place({ state }) {
          if (state.status === "placed") {
            return err("alreadyPlaced", { id: state.id });
          }
          return { ...state, status: "placed" as const };
        },
      },
    });
    const placed = Order.rehydrate({ id: "ord_1", status: "placed" }, 1);

    const result = Order.place(placed);

    expect(result).toEqual({
      ok: false,
      error: "alreadyPlaced",
      data: { id: "ord_1" },
    });
  });

  it("rejects invalid state via invariants on create", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
        items: t.array(t.string()),
      }),
      errors: {},
      invariants: [
        {
          check: (state) => state.status !== "placed" || state.items.length > 0,
          message: "placed order must have items",
        },
      ],
      actions: {},
    });

    expect(() =>
      Order.create({ id: "ord_2", status: "placed", items: [] }),
    ).toThrow("Invalid Order: placed order must have items");
  });

  it("rejects invalid state via invariants on action transition", () => {
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
        status: t.enum(["draft", "placed"]),
        items: t.array(t.string()),
      }),
      errors: {},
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

    expect(() => Order.forcePlace(draft)).toThrow("Invalid Order: placed order must have items");
  });

  it("narrows error schemas via errors.pick()", () => {
    const emptyOrderSchema = t.object({});
    const alreadyPlacedSchema = t.object({ id: t.string() });
    const Order = aggregate("Order", {
      state: t.object({
        id: t.string(),
      }),
      errors: {
        emptyOrder: emptyOrderSchema,
        alreadyPlaced: alreadyPlacedSchema,
      },
      actions: {},
    });

    const picked = Order.errors.pick("alreadyPlaced");

    expect(Object.keys(picked)).toEqual(["alreadyPlaced"]);
    expect(picked.alreadyPlaced).toBe(alreadyPlacedSchema);
  });

  it.each(["pick", "name", "length", "prototype", "arguments", "caller", "call", "apply", "bind"])(
    "throws when config.errors defines reserved key %s",
    (reservedKey) => {
      expect(() =>
        aggregate("Order", {
          state: t.object({ id: t.string() }),
          errors: {
            [reservedKey]: t.object({}),
          },
          actions: {},
        }),
      ).toThrow(`Aggregate "Order" cannot define reserved error "${reservedKey}"`);
    },
  );

  it("prevents passing an instance from one aggregate into another aggregate's action", () => {
    const Order = aggregate("Order", {
      state: t.object({ id: t.string() }),
      errors: {},
      actions: {
        touch({ state }) {
          return state;
        },
      },
    });
    const Customer = aggregate("Customer", {
      state: t.object({ id: t.string() }),
      errors: {},
      actions: {},
    });
    const customer = Customer.create({ id: "cust_1" });

    // @ts-expect-error Customer instance cannot be passed to Order.touch
    const result = Order.touch(customer);

    expect(isOk(result)).toBe(true);
  });
});

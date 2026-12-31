import { describe, expect, expectTypeOf, it } from "vitest";
import { t } from "../../schema/t";
import { aggregate } from "./aggregate";
import { AggregateValidationError } from "./invariants";
import { event } from "../events/event";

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

  it("changes the state of the instance and queues emitted events", () => {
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

    const result = draft.place(2500);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(draft).toEqual({ state: { id: "ord_1", status: "placed", total: 2500 }, version: 0 });
    expect(Order.drainEvents(draft)).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_1" } },
    ]);
    expect(Order.drainEvents(draft)).toEqual([]);
  });

  it("changes only the instance that the action is called on", () => {
    const Counter = createCounter();
    const first = Counter.create({ id: "c1", total: 0 });
    const second = Counter.create({ id: "c2", total: 0 });

    first.raise();
    first.raise();

    expect(first.state.total).toBe(2);
    expect(second.state.total).toBe(0);
  });

  it("keeps the events of consecutive actions in order", () => {
    const Counter = createCounter();
    const counter = Counter.create({ id: "c1", total: 0 });

    counter.raise();
    counter.raise();

    expect(Counter.drainEvents(counter).map(({ payload }) => payload)).toEqual([
      { total: 1 },
      { total: 2 },
    ]);
  });

  it("rejects changes to the state that bypass an action", () => {
    const counter = createCounter().create({ id: "c1", total: 0 });

    expect(() => Object.assign(counter, { state: { id: "c1", total: 9 } })).toThrow(TypeError);
    expect(() => Object.assign(counter.state, { total: 9 })).toThrow(TypeError);
    expect(counter.state.total).toBe(0);
  });

  it("returns { ok: false, error, data } via fail.<errorName>() without changing the instance", () => {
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
            return fail.alreadyPlaced({ id: state.id });
          }
          return { ...state, status: "placed" as const };
        },
      },
    });
    const placed = Order.rehydrate({ id: "ord_1", status: "placed" }, 2);

    const result = placed.place();

    expect(result).toEqual({
      ok: false,
      error: "alreadyPlaced",
      data: { id: "ord_1" },
    });
    expect(placed.state).toEqual({ id: "ord_1", status: "placed" });
    expect(placed.version).toBe(2);
    expect(Order.drainEvents(placed)).toEqual([]);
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

    expect(() => draft.forcePlace()).toThrow("Invalid Order: placed order must have items");
    expect(draft.state.status).toBe("draft");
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

  it("throws when config.errors defines the reserved name pick", () => {
    expect(() =>
      aggregate("Order", {
        state: t.object({ id: t.string() }),
        errors: { pick: t.object({}) },
        actions: {},
      }),
    ).toThrow('Aggregate "Order" cannot define reserved error "pick"');
  });

  it("requires the state to have an id", () => {
    aggregate("Order", {
      // @ts-expect-error a repository loads an aggregate by its id
      state: t.object({ status: t.string() }),
      errors: {},
      actions: {},
    });
  });

  it.each(["state", "version", "then"])("throws when an action is named %s", (actionName) => {
    expect(() =>
      aggregate("Order", {
        state: t.object({ id: t.string() }),
        errors: {},
        actions: { [actionName]: ({ state }: { state: { id: string } }) => state },
      }),
    ).toThrow(`Aggregate "Order" cannot define reserved action "${actionName}"`);
  });

  it("does not own a copy of an instance with edited state", () => {
    const Counter = createCounter();
    const counter = Counter.create({ id: "c1", total: 0 });

    const forged = { ...counter, state: { id: "c1", total: 9 } };

    expect(Counter.owns(counter)).toBe(true);
    expect(Counter.owns(forged)).toBe(false);
  });

  it("answers questions about the current state with derived functions", () => {
    const Basket = createBasket();
    const basket = Basket.create({ id: "b1", quantity: 2 });

    const before = basket.hasMoreThan(4);
    basket.add(3);

    expect(before).toBe(false);
    expect(basket.hasMoreThan(4)).toBe(true);
    expectTypeOf(basket.hasMoreThan).toEqualTypeOf<(limit: number) => boolean>();
  });

  it("gives actions the derived functions, about the state before the action", () => {
    const basket = createBasket().create({ id: "b1", quantity: 10 });

    const result = basket.add(1);

    expect(result).toEqual({ ok: false, error: "full", data: undefined });
    expect(basket.state.quantity).toBe(10);
  });

  it("does not let a derived function fail or emit", () => {
    aggregate("Basket", {
      state: t.object({ id: t.string() }),
      errors: { full: t.void() },
      derived: {
        // @ts-expect-error only actions can fail
        failing: ({ fail }) => fail.full(),
        // @ts-expect-error only actions can emit
        emitting: ({ emit }) => emit,
      },
      actions: {},
    });
  });

  it("shows only data when an instance with derived functions is stored", () => {
    const basket = createBasket().rehydrate({ id: "b1", quantity: 2 }, 3);

    expect(JSON.stringify(basket)).toBe('{"state":{"id":"b1","quantity":2},"version":3}');
  });

  it.each([
    { derivedName: "state", message: 'cannot define reserved derived function "state"' },
    { derivedName: "then", message: 'cannot define reserved derived function "then"' },
    { derivedName: "place", message: 'both an action and a derived function named "place"' },
  ])("throws when a derived function is named $derivedName", ({ derivedName, message }) => {
    expect(() =>
      aggregate("Order", {
        state: t.object({ id: t.string() }),
        errors: {},
        derived: { [derivedName]: () => true },
        actions: { place: ({ state }) => state },
      }),
    ).toThrow(message);
  });

  it("accepts an action that returns one of several literals of the state", () => {
    const Ticket = aggregate("Ticket", {
      state: t.object({ id: t.string(), status: t.enum(["open", "answered", "closed"]) }),
      errors: { closed: t.void() },
      actions: {
        reply({ state, fail }, byCustomer: boolean) {
          if (state.status === "closed") return fail.closed();
          if (byCustomer) return { ...state, status: "open" };
          return { ...state, status: "answered" };
        },
      },
    });
    const ticket = Ticket.create({ id: "t1", status: "open" });

    ticket.reply(false);

    expect(ticket.state.status).toBe("answered");
  });

  function createBasket() {
    return aggregate("Basket", {
      state: t.object({ id: t.string(), quantity: t.int() }),
      errors: { full: t.void() },
      derived: {
        hasMoreThan: ({ state }, limit: number) => state.quantity > limit,
      },
      actions: {
        add({ state, derived, fail }, quantity: number) {
          if (derived.hasMoreThan(9)) return fail.full();
          return { ...state, quantity: state.quantity + quantity };
        },
      },
    });
  }

  function createCounter() {
    const CounterRaised = event("CounterRaised", t.object({ total: t.int() }));
    return aggregate("Counter", {
      state: t.object({ id: t.string(), total: t.int() }),
      errors: {},
      actions: {
        raise({ state, emit }) {
          const total = state.total + 1;
          emit(CounterRaised.create({ total }));
          return { ...state, total };
        },
      },
    });
  }
});

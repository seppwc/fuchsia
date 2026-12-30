import type { EventDefinition } from "../../domain/events/event";
import { assertOperationSchema } from "../definition-checks";
import type { ContractMethods, ContractSchemas } from "./contract-methods";

export type ContractEvents = Readonly<Record<string, EventDefinition<string, unknown>>>;

export interface ContractConfig<TMethods, TEvents> {
  /** What other contexts may ask: a name for the `schema` of each query that answers. */
  readonly methods?: TMethods;
  /** What other contexts may react to. */
  readonly events?: TEvents;
}

export interface ContractDefinition<TMethods = ContractSchemas, TEvents = ContractEvents> {
  readonly kind: "contract";
  readonly name: string;
  readonly methods: Readonly<TMethods>;
  readonly events: Readonly<TEvents>;
  /** Selects the methods that an adapter needs, for its `uses`. */
  pick<const K extends keyof TMethods & string>(...methods: K[]): ContractMethods<Pick<TMethods, K>>;
}

export function isContract(value: unknown): value is ContractDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "contract"
  );
}

function assertEvents(name: string, events: Readonly<Record<string, unknown>>): void {
  for (const [eventName, candidate] of Object.entries(events)) {
    const { create } = (candidate ?? {}) as { create?: unknown };
    if (typeof create !== "function") {
      throw new Error(`Contract "${name}" events.${eventName} must be defined with event().`);
    }
  }
}

/**
 * Declares what a context offers to the others, in the `index.ts` of the context. The name is
 * that of the context, in camelCase.
 */
export function contract<
  TMethods extends ContractSchemas = Record<never, never>,
  TEvents extends ContractEvents = Record<never, never>,
>(name: string, config: ContractConfig<TMethods, TEvents>): ContractDefinition<TMethods, TEvents> {
  if (typeof name !== "string" || name.trim() === "") {
    throw new Error("contract() requires a non-empty name.");
  }
  const methods = Object.freeze({ ...config.methods }) as TMethods;
  const events = Object.freeze({ ...config.events }) as TEvents;
  for (const [methodName, schema] of Object.entries(methods)) {
    assertOperationSchema(`Contract "${name}" methods.${methodName}`, schema);
  }
  assertEvents(name, events);

  return Object.freeze({
    kind: "contract",
    name,
    methods,
    events,
    pick<const K extends keyof TMethods & string>(
      ...picked: K[]
    ): ContractMethods<Pick<TMethods, K>> {
      if (picked.length === 0) {
        throw new Error(`Contract "${name}".pick() requires at least one method name.`);
      }
      const unknown = picked.find((methodName) => !Object.hasOwn(methods, methodName));
      if (unknown !== undefined) {
        throw new Error(`Contract "${name}" has no method "${unknown}".`);
      }
      return Object.freeze({
        kind: "contractMethods",
        contract: name,
        methods: Object.freeze(
          Object.fromEntries(picked.map((methodName) => [methodName, methods[methodName]])),
        ) as unknown as Pick<TMethods, K>,
      });
    },
  });
}

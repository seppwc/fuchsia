import type { EventDefinition } from "../domain/events/event";
import type { LoadedContexts } from "../node/context-loader";

export type EventUsers = Pick<LoadedContexts, "contracts" | "subscribers" | "sagas">;

interface EventUse {
  /** Names the definition in messages, such as `subscriber "billing.reverseLedger"`. */
  readonly user: string;
  readonly event: EventDefinition<string, unknown>;
}

function findEventUses({ contracts, subscribers, sagas }: EventUsers): EventUse[] {
  return [
    ...Object.entries(contracts).flatMap(([name, { events }]) =>
      Object.values(events).map((event) => ({ user: `contract "${name}"`, event })),
    ),
    ...Object.entries(subscribers).map(([name, { on }]) => ({
      user: `subscriber "${name}"`,
      event: on,
    })),
    ...Object.entries(sagas).flatMap(([name, { on, steps }]) =>
      [on, ...steps.flatMap(({ waitFor }) => waitFor.map((awaited) => awaited.on))].map(
        (event) => ({ user: `saga "${name}"`, event }),
      ),
    ),
  ];
}

/** Events are delivered by name, so two with the same name would reach each other's subscribers. */
export function assertDistinctEvents(users: EventUsers): void {
  const firstUseByName = new Map<string, EventUse>();
  for (const use of findEventUses(users)) {
    const { name } = use.event;
    const firstUse = firstUseByName.get(name);
    if (firstUse && firstUse.event !== use.event) {
      throw new Error(
        `Two different events are named "${name}": the one of ${firstUse.user}, and the one of ${use.user}. Give one of them another name.`,
      );
    }
    firstUseByName.set(name, firstUse ?? use);
  }
}

import type { DomainEvent } from "../domain/events/event";
import { createCallContext } from "../application/call-context";
import type { SagaDefinition, SagaExample } from "../application/sagas/saga";
import {
  planSagaDeliveries,
  readMessage,
  type OutgoingDelivery,
} from "../application/sagas/saga-deliveries";
import { SagaRunner } from "../application/sagas/saga-runner";
import type { SagaRecord } from "../application/sagas/saga-store";
import { ExampleAdapters, type PortStubs } from "./example-adapters";
import { InMemorySagaStore } from "./in-memory-saga-store";
import { describeMismatch, formatValue } from "./mismatch";

const REQUEST_ID = "example";

/** Runs a saga without waiting. Timeouts happen once nothing else does. */
class SagaRehearsal {
  readonly undone: string[] = [];
  readonly store = new InMemorySagaStore();
  private readonly runner: SagaRunner;
  private readonly timeouts: OutgoingDelivery[] = [];

  constructor(
    private readonly name: string,
    private readonly definition: SagaDefinition,
    stubs: PortStubs | undefined,
  ) {
    const uses = [...definition.steps.map((step) => step.uses), definition.uses];
    this.runner = new SagaRunner({
      sagas: { [name]: definition },
      store: this.store,
      adapters: new ExampleAdapters(uses, stubs).adapters,
      transaction: { run: (fn) => fn(undefined) },
    });
  }

  async receive(event: DomainEvent): Promise<void> {
    const deliveries = planSagaDeliveries({ [this.name]: this.definition }, [event], REQUEST_ID);
    if (deliveries.length === 0) {
      throw new Error(`no step waits for the event "${event.type}"`);
    }
    await this.deliver(deliveries);
  }

  async timeOut(): Promise<void> {
    while (this.timeouts.length > 0) {
      await this.deliver(this.timeouts.splice(0));
    }
  }

  private async deliver(deliveries: readonly OutgoingDelivery[]): Promise<void> {
    const queue = [...deliveries];
    for (let delivery = queue.shift(); delivery; delivery = queue.shift()) {
      await this.runner.run(delivery, createCallContext(delivery), async (_tx, output) => {
        for (const message of output.deliveries) {
          const caused = { ...message, requestId: REQUEST_ID };
          const isTimeout = readMessage(caused)?.task === "timeout";
          (isTimeout ? this.timeouts : queue).push(caused);
        }
      });
      const message = readMessage(delivery);
      if (message?.task === "undo") {
        this.undone.push(message.step);
      }
    }
  }
}

function checkSaga(
  { expect: expected }: SagaDefinition["examples"][number],
  { status, state, failure }: SagaRecord,
  undone: readonly string[],
): string | null {
  if ("state" in expected) {
    return status === "done"
      ? describeMismatch("state", expected.state, state)
      : `expected state ${formatValue(expected.state)}, but step "${failure?.step}" failed with "${failure?.error}"`;
  }
  if (failure?.error !== expected.error) {
    const actual = failure ? `got "${failure.error}"` : `succeeded with ${formatValue(state)}`;
    return `expected error "${expected.error}", but ${actual}`;
  }
  return describeMismatch("undone steps", expected.undone, undone);
}

/** Runs one example and returns why it failed, or `null`. */
export async function runSagaExample(
  name: string,
  definition: SagaDefinition,
  example: SagaDefinition["examples"][number],
): Promise<string | null> {
  const { start, given, events = [] } = example as SagaExample<unknown, unknown, [], object>;
  try {
    const rehearsal = new SagaRehearsal(name, definition, given as PortStubs | undefined);
    await rehearsal.receive({ type: definition.on.name, payload: start });
    for (const event of events) {
      await rehearsal.receive(event);
    }
    await rehearsal.timeOut();

    const [record, anotherRecord] = rehearsal.store.all;
    if (!record || anotherRecord) {
      return "has an event that belongs to another saga";
    }
    return checkSaga(example, record, rehearsal.undone);
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message : String(error)}`;
  }
}

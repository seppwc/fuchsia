import type { DomainEvent } from "../domain/events/event";
import { createCallContext } from "../application/call-context";
import type { PortUses } from "../application/ports/ports";
import { isRepository } from "../application/ports/repository";
import type {
  RunnableSubscriberExample,
  SubscriberDefinition,
} from "../application/subscribers/subscriber";
import { SubscriberRunner } from "../application/subscribers/subscriber-runner";
import { canSave, ExampleAdapters, type PortStubs, type RecordedSave } from "./example-adapters";
import { describeMismatch, formatValue } from "./mismatch";

/** What `run()` receives as its `idempotencyKey` in every example. */
const IDEMPOTENCY_KEY = "example";

type ExpectedCalls = NonNullable<RunnableSubscriberExample["expect"]["calls"]>;

/** Records the calls of the write ports, which are what a subscriber does to the outside. */
class PortCalls {
  private readonly checks: (() => string | null)[] = [];

  constructor(private readonly expectedByUse: ExpectedCalls) {}

  /** Returns the stubs with those of the write ports replaced by recording ones. */
  record(uses: PortUses, stubs: PortStubs): PortStubs {
    const recording = Object.entries(uses)
      .filter(([, port]) => port.kind === "write" && !isRepository(port))
      .map(([useName]) => [useName, this.recordMethods(useName, stubs[useName] ?? {})]);
    return { ...stubs, ...Object.fromEntries(recording) };
  }

  describeMismatch(): string | null {
    return this.checks.map((check) => check()).find((mismatch) => mismatch !== null) ?? null;
  }

  private recordMethods(
    useName: string,
    stubs: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> {
    const expectedByMethod = this.expectedByUse[useName] ?? {};
    const methodNames = new Set([...Object.keys(stubs), ...Object.keys(expectedByMethod)]);
    return Object.fromEntries(
      [...methodNames].map((methodName) => [
        methodName,
        this.recordMethod(
          `calls of ${useName}.${methodName}`,
          expectedByMethod[methodName] ?? [],
          stubs[methodName],
        ),
      ]),
    );
  }

  private recordMethod(
    label: string,
    expected: readonly unknown[],
    stub: unknown,
  ): (...args: unknown[]) => unknown {
    const calls: unknown[][] = [];
    this.checks.push(() => describeMismatch(label, expected, calls));
    return (...args) => {
      calls.push(args);
      return typeof stub === "function" ? (stub as (...args: unknown[]) => unknown)(...args) : stub;
    };
  }
}

function checkSave(
  uses: PortUses,
  { saved, events }: RunnableSubscriberExample["expect"],
  recordedSave: RecordedSave | null,
): string | null {
  if (canSave(uses) && saved === undefined) {
    return `must declare expect.saved: the saved state, or null; it saved ${formatValue(recordedSave?.state ?? null)}`;
  }
  return (
    describeMismatch("saved state", saved ?? null, recordedSave?.state ?? null) ??
    describeMismatch("events", events ?? [], recordedSave?.events ?? [])
  );
}

/** Runs one example and returns why it failed, or `null`. */
export async function runSubscriberExample(
  name: string,
  definition: SubscriberDefinition,
  { event: payload, given = {}, expect: expected }: RunnableSubscriberExample,
): Promise<string | null> {
  const { on, uses } = definition;
  try {
    const calls = new PortCalls(expected.calls ?? {});
    const fakes = new ExampleAdapters([uses], calls.record(uses, given));
    const runner = new SubscriberRunner({
      subscribers: { [name]: definition },
      adapters: fakes.adapters,
    });
    const event: DomainEvent = on.create(payload as never);
    const context = createCallContext({});
    await runner.run(
      { id: IDEMPOTENCY_KEY, subscriber: name, event, requestId: context.requestId },
      context,
    );
    return checkSave(uses, expected, fakes.recordedSave) ?? calls.describeMismatch();
  } catch (error) {
    return `threw: ${error instanceof Error ? error.message : String(error)}`;
  }
}

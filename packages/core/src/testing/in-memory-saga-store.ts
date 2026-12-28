import type { SagaRecord, SagaStore } from "../application/sagas/saga-store";

/** Holds the sagas of one example. It has no transactions. */
export class InMemorySagaStore implements SagaStore {
  private readonly records = new Map<string, SagaRecord>();

  get all(): readonly SagaRecord[] {
    return [...this.records.values()];
  }

  async load(saga: string, id: string): Promise<SagaRecord | null> {
    return this.records.get(this.keyOf({ saga, id })) ?? null;
  }

  async create(record: SagaRecord): Promise<boolean> {
    if (this.records.has(this.keyOf(record))) {
      return false;
    }
    await this.save(record);
    return true;
  }

  async save(record: SagaRecord): Promise<void> {
    this.records.set(this.keyOf(record), record);
  }

  private keyOf({ saga, id }: Pick<SagaRecord, "saga" | "id">): string {
    return JSON.stringify([saga, id]);
  }
}

export interface TransactionPort {
  /** Commit when `fn` resolves. Roll back and rethrow when it rejects. */
  run<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

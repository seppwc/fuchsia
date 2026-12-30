/** Resolves when the process gets a signal to stop. */
export function waitForStopSignal(): Promise<void> {
  return new Promise((resolvePromise) => {
    process.once("SIGINT", () => resolvePromise());
    process.once("SIGTERM", () => resolvePromise());
  });
}

/**
 * Sends what `action` prints to standard output, such as a `console.log()` in
 * the user's modules, to standard error instead.
 */
export async function divertStdout<T>(action: () => Promise<T>): Promise<T> {
  const originalWrite = process.stdout.write;
  process.stdout.write = process.stderr.write.bind(process.stderr);
  try {
    return await action();
  } finally {
    process.stdout.write = originalWrite;
  }
}

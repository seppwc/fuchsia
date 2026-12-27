import type { TextOutput } from "./cli-command";

const JSON_INDENT = 2;

/**
 * Writes what `createResult` resolves to as JSON, and nothing else: what the
 * user's modules print to standard output meanwhile goes to standard error.
 */
export async function printJson<T>(
  stdout: TextOutput,
  createResult: () => Promise<T>,
): Promise<T> {
  const result = await divertStdout(createResult);
  stdout.write(`${JSON.stringify(result, null, JSON_INDENT)}\n`);
  return result;
}

async function divertStdout<T>(action: () => Promise<T>): Promise<T> {
  const originalWrite = process.stdout.write;
  process.stdout.write = process.stderr.write.bind(process.stderr);
  try {
    return await action();
  } finally {
    process.stdout.write = originalWrite;
  }
}

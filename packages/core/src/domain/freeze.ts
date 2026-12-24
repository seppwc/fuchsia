export function deepFreeze<T>(input: T): Readonly<T> {
  if (typeof input !== "object" || input === null || input instanceof Date) {
    return input;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      deepFreeze(item);
    }
    return Object.freeze(input);
  }
  for (const prop of Object.values(input)) {
    deepFreeze(prop);
  }
  return Object.freeze(input);
}

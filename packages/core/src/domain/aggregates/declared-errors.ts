import type { ErrorSchemas } from "../results/failures";

export type AggregateErrors<Errors extends ErrorSchemas> = Readonly<Errors> & {
  pick<const K extends Extract<keyof Errors, string>>(...keys: K[]): Pick<Readonly<Errors>, K>;
};

export const PICK = "pick";

export function createPickableErrors<Errors extends ErrorSchemas>(
  aggregateName: string,
  errors: Errors,
): AggregateErrors<Errors> {
  function pick(...keys: string[]): ErrorSchemas {
    return Object.freeze(
      Object.fromEntries(
        keys.map((key) => {
          const schema = errors[key];
          if (!schema) {
            throw new Error(`Aggregate "${aggregateName}" has no error "${key}"`);
          }
          return [key, schema];
        }),
      ),
    );
  }
  const pickable = Object.defineProperty({ ...errors }, PICK, { value: pick, enumerable: false });
  return Object.freeze(pickable) as AggregateErrors<Errors>;
}

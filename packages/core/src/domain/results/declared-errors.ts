import type { ErrorSchemas } from "./failures";

export type DeclaredErrors<Errors extends ErrorSchemas> = Readonly<Errors> & {
  pick<const K extends Extract<keyof Errors, string>>(...keys: K[]): Pick<Readonly<Errors>, K>;
};

const PICK = "pick";

export function createPickableErrors<Errors extends ErrorSchemas>(
  /** Names the definition in messages, such as `Aggregate "Order"`. */
  owner: string,
  errors: Errors,
): DeclaredErrors<Errors> {
  if (PICK in errors) {
    throw new Error(`${owner} cannot define reserved error "${PICK}"`);
  }
  function pick(...keys: string[]): ErrorSchemas {
    return Object.freeze(
      Object.fromEntries(
        keys.map((key) => {
          const schema = errors[key];
          if (!schema) {
            throw new Error(`${owner} has no error "${key}"`);
          }
          return [key, schema];
        }),
      ),
    );
  }
  const pickable = Object.defineProperty({ ...errors }, PICK, { value: pick, enumerable: false });
  return Object.freeze(pickable) as DeclaredErrors<Errors>;
}

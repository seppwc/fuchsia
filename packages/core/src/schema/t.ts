import type { TypeIr } from "./type-ir";

export type Id<Name extends string> = string & { readonly __brand: Name };

export interface ValidationIssue {
  readonly path: readonly (string | number)[];
  readonly code: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export interface Schema<T> {
  parse(input: unknown): ValidationResult<T>;
  toIr(): TypeIr;
}

export interface OptionalSchema<T> extends Schema<T | undefined> {
  readonly isOptional: true;
}

export interface IntSchema extends Schema<number> {
  min(minValue: number): IntSchema;
}

export interface StringSchema extends Schema<string> {
  /** The least number of characters, as counted by `String.length`. */
  min(minLength: number): StringSchema;
  /** The greatest number of characters, as counted by `String.length`. */
  max(maxLength: number): StringSchema;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

/**
 * `T` without the methods of the value objects in it. Whatever parses its input
 * accepts this, so callers can pass literals instead of creating each value.
 */
export type PlainData<T> = T extends string | number | boolean | null | undefined | Date
  ? T
  : T extends readonly unknown[]
    ? { [K in keyof T]: PlainData<T[K]> }
    : T extends object
      ? { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: PlainData<T[K]> }
      : T;

type OptionalKeys<Fields extends Record<string, Schema<unknown>>> = {
  [K in keyof Fields]: Fields[K] extends OptionalSchema<unknown> ? K : never;
}[keyof Fields];

type RequiredKeys<Fields extends Record<string, Schema<unknown>>> = Exclude<
  keyof Fields,
  OptionalKeys<Fields>
>;

type Prettify<T> = {
  [K in keyof T]: T[K];
} & {};

type InferObject<Fields extends Record<string, Schema<unknown>>> = Prettify<
  { [K in RequiredKeys<Fields>]: Infer<Fields[K]> } & {
    [K in OptionalKeys<Fields>]?: Infer<Fields[K]>;
  }
>;

function failIssue(
  code: string,
  message: string,
  path: readonly (string | number)[] = [],
): ValidationResult<never> {
  return { ok: false, issues: [{ path, code, message }] };
}

function isOptionalSchema(schema: Schema<unknown>): schema is OptionalSchema<unknown> {
  return "isOptional" in schema && schema.isOptional === true;
}

function createIntSchema(minValue?: number): IntSchema {
  return {
    min(nextMin: number): IntSchema {
      return createIntSchema(minValue !== undefined ? Math.max(minValue, nextMin) : nextMin);
    },
    parse(input: unknown): ValidationResult<number> {
      if (typeof input !== "number" || !Number.isInteger(input)) {
        return failIssue("invalid_type", "Expected integer");
      }
      if (minValue !== undefined && input < minValue) {
        return failIssue("too_small", `Expected integer >= ${minValue}`);
      }
      return { ok: true, value: input };
    },
    toIr(): TypeIr {
      return minValue !== undefined ? { kind: "int", min: minValue } : { kind: "int" };
    },
  };
}

interface LengthLimits {
  readonly min?: number;
  readonly max?: number;
}

function createStringSchema(limits: LengthLimits = {}): StringSchema {
  const { min = 0, max = Infinity } = limits;
  return {
    min(minLength: number): StringSchema {
      return createStringSchema({ ...limits, min: Math.max(min, minLength) });
    },
    max(maxLength: number): StringSchema {
      return createStringSchema({ ...limits, max: Math.min(max, maxLength) });
    },
    parse(input: unknown): ValidationResult<string> {
      if (typeof input !== "string") {
        return failIssue("invalid_type", "Expected string");
      }
      if (input.length < min) {
        return failIssue("too_small", `Expected at least ${min} character(s)`);
      }
      if (input.length > max) {
        return failIssue("too_big", `Expected at most ${max} character(s)`);
      }
      return { ok: true, value: input };
    },
    toIr(): TypeIr {
      return { kind: "string", ...limits };
    },
  };
}

export function isSchema(value: unknown): value is Schema<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "parse" in value &&
    typeof (value as { parse: unknown }).parse === "function" &&
    "toIr" in value &&
    typeof (value as { toIr: unknown }).toIr === "function"
  );
}

export const t = {
  string(): StringSchema {
    return createStringSchema();
  },

  int(): IntSchema {
    return createIntSchema();
  },

  boolean(): Schema<boolean> {
    return {
      parse(input: unknown): ValidationResult<boolean> {
        if (typeof input !== "boolean") {
          return failIssue("invalid_type", "Expected boolean");
        }
        return { ok: true, value: input };
      },
      toIr(): TypeIr {
        return { kind: "boolean" };
      },
    };
  },

  /** For what carries no data, such as an error whose name says it all. Accepts only `undefined`. */
  void(): Schema<void> {
    return {
      parse(input: unknown): ValidationResult<void> {
        if (input !== undefined) {
          return failIssue("invalid_type", "Expected no value");
        }
        return { ok: true, value: undefined };
      },
      toIr(): TypeIr {
        return { kind: "void" };
      },
    };
  },

  date(): Schema<Date> {
    return {
      parse(input: unknown): ValidationResult<Date> {
        if (input instanceof Date) {
          if (Number.isNaN(input.getTime())) {
            return failIssue("invalid_date", "Expected valid Date");
          }
          return { ok: true, value: input };
        }
        if (typeof input === "string" && input.trim().length > 0) {
          const parsed = new Date(input);
          if (!Number.isNaN(parsed.getTime())) {
            return { ok: true, value: parsed };
          }
          return failIssue("invalid_date", "Expected valid ISO date string");
        }
        return failIssue("invalid_type", "Expected Date or ISO date string");
      },
      toIr(): TypeIr {
        return { kind: "date" };
      },
    };
  },

  id<const Name extends string>(entity: Name): Schema<Id<Name>> {
    return {
      parse(input: unknown): ValidationResult<Id<Name>> {
        if (typeof input !== "string") {
          return failIssue("invalid_type", `Expected ${entity} ID string`);
        }
        if (input.length === 0) {
          return failIssue("invalid_id", `Expected non-empty ${entity} ID`);
        }
        return { ok: true, value: input as Id<Name> };
      },
      toIr(): TypeIr {
        return { kind: "id", entity };
      },
    };
  },

  enum<const Values extends readonly [string, ...string[]]>(
    values: Values,
  ): Schema<Values[number]> {
    return {
      parse(input: unknown): ValidationResult<Values[number]> {
        if (typeof input !== "string" || !values.includes(input)) {
          return failIssue("invalid_enum", `Expected one of: ${values.join(", ")}`);
        }
        return { ok: true, value: input as Values[number] };
      },
      toIr(): TypeIr {
        return { kind: "enum", values: [...values] };
      },
    };
  },

  object<const Fields extends Record<string, Schema<unknown>>>(
    fields: Fields,
  ): Schema<InferObject<Fields>> {
    return {
      parse(input: unknown): ValidationResult<InferObject<Fields>> {
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return failIssue("invalid_type", "Expected object");
        }

        const record = input as Record<string, unknown>;
        const output: Record<string, unknown> = {};
        const issues: ValidationIssue[] = [];

        for (const [key, fieldSchema] of Object.entries(fields)) {
          const rawValue = record[key];
          if (rawValue === undefined && isOptionalSchema(fieldSchema)) {
            continue;
          }
          const fieldResult = fieldSchema.parse(rawValue);
          if (fieldResult.ok) {
            if (fieldResult.value !== undefined) {
              output[key] = fieldResult.value;
            }
          } else {
            for (const issue of fieldResult.issues) {
              issues.push({
                path: [key, ...issue.path],
                code: issue.code,
                message: issue.message,
              });
            }
          }
        }

        if (issues.length > 0) {
          return { ok: false, issues };
        }
        return { ok: true, value: output as InferObject<Fields> };
      },
      toIr(): TypeIr {
        const irFields: Record<string, TypeIr> = {};
        for (const [key, fieldSchema] of Object.entries(fields)) {
          irFields[key] = fieldSchema.toIr();
        }
        return { kind: "object", fields: irFields };
      },
    };
  },

  array<Item extends Schema<unknown>>(element: Item): Schema<Infer<Item>[]> {
    return {
      parse(input: unknown): ValidationResult<Infer<Item>[]> {
        if (!Array.isArray(input)) {
          return failIssue("invalid_type", "Expected array");
        }

        const output: Infer<Item>[] = [];
        const issues: ValidationIssue[] = [];

        for (let index = 0; index < input.length; index += 1) {
          const itemResult = element.parse(input[index]);
          if (itemResult.ok) {
            output.push(itemResult.value as Infer<Item>);
          } else {
            for (const issue of itemResult.issues) {
              issues.push({
                path: [index, ...issue.path],
                code: issue.code,
                message: issue.message,
              });
            }
          }
        }

        if (issues.length > 0) {
          return { ok: false, issues };
        }
        return { ok: true, value: output };
      },
      toIr(): TypeIr {
        return { kind: "array", element: element.toIr() };
      },
    };
  },

  /** Tries the options in order, and returns the value of the first that accepts the input. */
  union<const Options extends readonly [Schema<unknown>, Schema<unknown>, ...Schema<unknown>[]]>(
    options: Options,
  ): Schema<Infer<Options[number]>> {
    return {
      parse(input: unknown): ValidationResult<Infer<Options[number]>> {
        for (const option of options) {
          const result = option.parse(input);
          if (result.ok) {
            return result as ValidationResult<Infer<Options[number]>>;
          }
        }
        return failIssue("invalid_union", "Expected a value that matches one of the options");
      },
      toIr(): TypeIr {
        return { kind: "union", options: options.map((option) => option.toIr()) };
      },
    };
  },

  nullable<S extends Schema<unknown>>(inner: S): Schema<Infer<S> | null> {
    return {
      parse(input: unknown): ValidationResult<Infer<S> | null> {
        if (input === null) {
          return { ok: true, value: null };
        }
        return inner.parse(input) as ValidationResult<Infer<S>>;
      },
      toIr(): TypeIr {
        return { kind: "nullable", inner: inner.toIr() };
      },
    };
  },

  optional<S extends Schema<unknown>>(inner: S): OptionalSchema<Infer<S>> {
    return {
      isOptional: true,
      parse(input: unknown): ValidationResult<Infer<S> | undefined> {
        if (input === undefined) {
          return { ok: true, value: undefined };
        }
        return inner.parse(input) as ValidationResult<Infer<S> | undefined>;
      },
      toIr(): TypeIr {
        return { kind: "optional", inner: inner.toIr() };
      },
    };
  },
};

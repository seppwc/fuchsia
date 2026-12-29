import type { LiteralValue, StringFormat, TypeIr } from "./type-ir";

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

export interface NumberSchema extends Schema<number> {
  min(minValue: number): NumberSchema;
  max(maxValue: number): NumberSchema;
}

export interface IntSchema extends Schema<number> {
  min(minValue: number): IntSchema;
  max(maxValue: number): IntSchema;
}

export interface StringSchema extends Schema<string> {
  /** The least number of characters, as counted by `String.length`. */
  min(minLength: number): StringSchema;
  /** The greatest number of characters, as counted by `String.length`. */
  max(maxLength: number): StringSchema;
  format(format: StringFormat): StringSchema;
  /**
   * A regular expression that a part of the string must match. Start it with `^` and end
   * it with `$` to check the whole string.
   */
  pattern(pattern: RegExp, message?: string): StringSchema;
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

interface Limits {
  readonly min?: number;
  readonly max?: number;
}

function createNumericSchema(
  type: {
    readonly kind: "int" | "number";
    readonly label: string;
    readonly accepts: (input: number) => boolean;
  },
  limits: Limits = {},
): NumberSchema {
  const { min = -Infinity, max = Infinity } = limits;
  return {
    min(minValue: number): NumberSchema {
      return createNumericSchema(type, { ...limits, min: Math.max(min, minValue) });
    },
    max(maxValue: number): NumberSchema {
      return createNumericSchema(type, { ...limits, max: Math.min(max, maxValue) });
    },
    parse(input: unknown): ValidationResult<number> {
      if (typeof input !== "number" || !type.accepts(input)) {
        return failIssue("invalid_type", `Expected ${type.label}`);
      }
      if (input < min) {
        return failIssue("too_small", `Expected ${type.label} >= ${min}`);
      }
      if (input > max) {
        return failIssue("too_big", `Expected ${type.label} <= ${max}`);
      }
      return { ok: true, value: input };
    },
    toIr(): TypeIr {
      return { kind: type.kind, ...limits };
    },
  };
}

const FORMATS: Readonly<
  Record<StringFormat, { readonly pattern: RegExp; readonly message: string }>
> = {
  // What browsers accept in `<input type="email">`, from the HTML standard.
  email: {
    pattern:
      /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i,
    message: "Expected email address",
  },
  uuid: {
    pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    message: "Expected UUID",
  },
};

/** The flag that does not change what a pattern means to those who read it in an OpenAPI document. */
const UNICODE_FLAG = "u";

interface StringRules extends Limits {
  readonly format?: StringFormat;
  readonly pattern?: { readonly expression: RegExp; readonly message: string };
}

function createStringSchema(rules: StringRules = {}): StringSchema {
  const { min = 0, max = Infinity, format, pattern } = rules;
  return {
    min(minLength: number): StringSchema {
      return createStringSchema({ ...rules, min: Math.max(min, minLength) });
    },
    max(maxLength: number): StringSchema {
      return createStringSchema({ ...rules, max: Math.min(max, maxLength) });
    },
    format(nextFormat: StringFormat): StringSchema {
      if (format !== undefined) {
        throw new Error(`t.string() already has the format "${format}".`);
      }
      return createStringSchema({ ...rules, format: nextFormat });
    },
    pattern(expression: RegExp, message = `Expected string matching ${expression}`): StringSchema {
      if (pattern) {
        throw new Error(`t.string() already has the pattern ${pattern.expression}.`);
      }
      if (expression.flags !== "" && expression.flags !== UNICODE_FLAG) {
        throw new Error(`The pattern ${expression} can only have the flag "${UNICODE_FLAG}".`);
      }
      return createStringSchema({ ...rules, pattern: { expression, message } });
    },
    // Checks the length first, so that `.max()` limits how long a pattern can take.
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
      if (format !== undefined && !FORMATS[format].pattern.test(input)) {
        return failIssue("invalid_format", FORMATS[format].message);
      }
      if (pattern && !pattern.expression.test(input)) {
        return failIssue("invalid_format", pattern.message);
      }
      return { ok: true, value: input };
    },
    toIr(): TypeIr {
      const { pattern: _pattern, ...serializableRules } = rules;
      return {
        kind: "string",
        ...serializableRules,
        ...(pattern && { pattern: pattern.expression.source }),
      };
    },
  };
}

/** Adds where a value is to the issues in it. */
function issuesAt(
  key: string | number,
  issues: readonly ValidationIssue[],
): readonly ValidationIssue[] {
  return issues.map(({ path, code, message }) => ({ path: [key, ...path], code, message }));
}

function isPlainRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

/** The values of the field `key` that select this option of a discriminated union. */
function discriminatorValues(key: string, option: Schema<unknown>): readonly LiteralValue[] {
  const ir = option.toIr();
  const field = ir.kind === "object" ? ir.fields[key] : undefined;
  if (field?.kind === "literal") return [field.value];
  if (field?.kind === "enum") return field.values;
  throw new Error(
    `Each option of t.discriminatedUnion("${key}") must be an object with a t.literal() or t.enum() field "${key}".`,
  );
}

function groupByDiscriminator<Option extends Schema<unknown>>(
  key: string,
  options: readonly Option[],
): ReadonlyMap<unknown, Option> {
  const optionsByValue = new Map<unknown, Option>();
  for (const option of options) {
    for (const value of discriminatorValues(key, option)) {
      if (optionsByValue.has(value)) {
        throw new Error(
          `t.discriminatedUnion("${key}") has more than one option for ${JSON.stringify(value)}.`,
        );
      }
      optionsByValue.set(value, option);
    }
  }
  return optionsByValue;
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
    return createNumericSchema({ kind: "int", label: "integer", accepts: Number.isInteger });
  },

  /** Any finite number. Computers round fractions, so store money as an integer number of cents. */
  number(): NumberSchema {
    return createNumericSchema({ kind: "number", label: "number", accepts: Number.isFinite });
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

  /** Exactly one value. */
  literal<const Value extends LiteralValue>(value: Value): Schema<Value> {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("t.literal() requires a finite number.");
    }
    return {
      parse(input: unknown): ValidationResult<Value> {
        return input === value
          ? { ok: true, value }
          : failIssue("invalid_literal", `Expected ${JSON.stringify(value)}`);
      },
      toIr(): TypeIr {
        return { kind: "literal", value };
      },
    };
  },

  object<const Fields extends Record<string, Schema<unknown>>>(
    fields: Fields,
  ): Schema<InferObject<Fields>> {
    return {
      parse(input: unknown): ValidationResult<InferObject<Fields>> {
        if (!isPlainRecord(input)) {
          return failIssue("invalid_type", "Expected object");
        }

        const output: Record<string, unknown> = {};
        const issues: ValidationIssue[] = [];

        for (const [key, fieldSchema] of Object.entries(fields)) {
          const rawValue = input[key];
          if (rawValue === undefined && isOptionalSchema(fieldSchema)) {
            continue;
          }
          const fieldResult = fieldSchema.parse(rawValue);
          if (fieldResult.ok) {
            if (fieldResult.value !== undefined) {
              output[key] = fieldResult.value;
            }
          } else {
            issues.push(...issuesAt(key, fieldResult.issues));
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
            issues.push(...issuesAt(index, itemResult.issues));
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

  /** An object with any keys, whose values are all alike. */
  record<Value extends Schema<unknown>>(value: Value): Schema<Record<string, Infer<Value>>> {
    return {
      parse(input: unknown): ValidationResult<Record<string, Infer<Value>>> {
        if (!isPlainRecord(input)) {
          return failIssue("invalid_type", "Expected object");
        }

        const entries: [string, Infer<Value>][] = [];
        const issues: ValidationIssue[] = [];

        for (const [key, rawValue] of Object.entries(input)) {
          const valueResult = value.parse(rawValue);
          if (valueResult.ok) {
            entries.push([key, valueResult.value as Infer<Value>]);
          } else {
            issues.push(...issuesAt(key, valueResult.issues));
          }
        }

        if (issues.length > 0) {
          return { ok: false, issues };
        }
        // Unlike an assignment, this cannot replace the prototype if a key is `__proto__`.
        return { ok: true, value: Object.fromEntries(entries) };
      },
      toIr(): TypeIr {
        return { kind: "record", value: value.toIr() };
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

  /**
   * A union of objects that the field `key` tells apart. Each option has a `t.literal()`
   * or `t.enum()` there. Unlike `t.union()`, it reports what is wrong with the option.
   */
  discriminatedUnion<
    const Key extends string,
    const Options extends readonly [
      Schema<Readonly<Record<Key, LiteralValue>>>,
      Schema<Readonly<Record<Key, LiteralValue>>>,
      ...Schema<Readonly<Record<Key, LiteralValue>>>[],
    ],
  >(key: Key, options: Options): Schema<Infer<Options[number]>> {
    const optionsByValue = groupByDiscriminator<Schema<unknown>>(key, options);
    return {
      parse(input: unknown): ValidationResult<Infer<Options[number]>> {
        if (!isPlainRecord(input)) {
          return failIssue("invalid_type", "Expected object");
        }
        const option = optionsByValue.get(input[key]);
        return option
          ? (option.parse(input) as ValidationResult<Infer<Options[number]>>)
          : failIssue("invalid_enum", `Expected one of: ${[...optionsByValue.keys()].join(", ")}`, [
              key,
            ]);
      },
      toIr(): TypeIr {
        return {
          kind: "union",
          options: options.map((option) => option.toIr()),
          discriminator: key,
        };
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

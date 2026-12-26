import type { Infer, Schema, ValidationIssue, ValidationResult } from "../../schema/t";
import type { TypeIr } from "../../schema/type-ir";
import { deepFreeze } from "../freeze";

export class ValueValidationError extends Error {
  readonly valueName: string;
  readonly issues: readonly ValidationIssue[];

  constructor(valueName: string, issues: readonly ValidationIssue[]) {
    const summary = issues.map((issue) => issue.message).join("; ");
    super(`Invalid ${valueName}: ${summary}`);
    this.name = "ValueValidationError";
    this.valueName = valueName;
    this.issues = issues;
  }
}

interface ValueRefinement<T> {
  readonly predicate: (value: Readonly<T>) => boolean;
  readonly message: string;
  readonly path?: readonly (string | number)[];
}

const RESERVED_VALUE_KEYS = new Set([
  "name",
  "schema",
  "parse",
  "create",
  "refine",
  "toIr",
]);

export type ValueMethods = Record<string, (...args: never[]) => unknown>;

export interface BaseValueDefinition<
  Name extends string,
  T,
  Methods extends ValueMethods = Record<string, never>,
> extends Schema<Readonly<T>> {
  readonly name: Name;
  readonly schema: Schema<T>;
  create(input: T): Readonly<T>;
  refine(
    predicate: (value: Readonly<T>) => boolean,
    message: string,
    path?: readonly (string | number)[],
  ): ValueDefinition<Name, T, Methods>;
}

export type ValueDefinition<
  Name extends string,
  T,
  Methods extends ValueMethods = Record<string, never>,
> = BaseValueDefinition<Name, T, Methods> & Methods;

function buildValueDefinition<
  Name extends string,
  T,
  Methods extends ValueMethods,
>(
  name: Name,
  schema: Schema<T>,
  methods: Methods,
  refinements: readonly ValueRefinement<T>[],
): ValueDefinition<Name, T, Methods> {
  function parse(input: unknown): ValidationResult<Readonly<T>> {
    const parsed = schema.parse(input);
    if (!parsed.ok) {
      return parsed;
    }
    const frozen = deepFreeze(parsed.value);
    const issues: ValidationIssue[] = [];
    for (const refinement of refinements) {
      if (!refinement.predicate(frozen)) {
        issues.push({
          path: refinement.path ?? [],
          code: "custom_invariant",
          message: refinement.message,
        });
      }
    }
    if (issues.length > 0) {
      return { ok: false, issues };
    }
    return { ok: true, value: frozen };
  }

  function create(input: T): Readonly<T> {
    const result = parse(input);
    if (!result.ok) {
      throw new ValueValidationError(name, result.issues);
    }
    return result.value;
  }

  return {
    ...methods,
    name,
    schema,
    parse,
    create,
    refine(predicate, message, path) {
      return buildValueDefinition(name, schema, methods, [
        ...refinements,
        { predicate, message, path },
      ]);
    },
    toIr(): TypeIr {
      return schema.toIr();
    },
  };
}

/**
 * Defines an immutable value object. Use `.refine()` for every rule that the
 * schema builders cannot express.
 */
export function value<const Name extends string, S extends Schema<unknown>>(
  name: Name,
  schema: S,
): ValueDefinition<Name, Infer<S>>;
export function value<
  const Name extends string,
  S extends Schema<unknown>,
  Methods extends ValueMethods,
>(
  name: Name,
  schema: S,
  methods: Methods,
): ValueDefinition<Name, Infer<S>, Methods>;
export function value<
  const Name extends string,
  S extends Schema<unknown>,
  Methods extends ValueMethods = Record<string, never>,
>(
  name: Name,
  schema: S,
  methods?: Methods,
): ValueDefinition<Name, Infer<S>, Methods> {
  const resolvedMethods = (methods ?? {}) as Methods;
  for (const key of Object.keys(resolvedMethods)) {
    if (RESERVED_VALUE_KEYS.has(key)) {
      throw new Error(`Value "${name}" cannot define reserved method "${key}"`);
    }
  }
  return buildValueDefinition(name, schema as Schema<Infer<S>>, resolvedMethods, []);
}

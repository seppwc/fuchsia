import type {
  Infer,
  PlainData,
  Schema,
  ValidationIssue,
  ValidationResult,
} from "../../schema/t";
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

/** `then` would make an awaited value a promise, and `toJSON` would change how it is stored. */
const RESERVED_METHOD_NAMES = new Set(["then", "toJSON"]);

/** Exists only in types: what `create()` returns inside a method, before the methods are known. */
export interface CreatedValue {
  readonly __createdValue: true;
}

export interface ValueMethodContext<T> {
  readonly value: Readonly<T>;
  /** Validates the input and returns a new value of the same kind, with its methods. */
  create(input: PlainData<T>): CreatedValue;
}

export type ValueMethodFn<T, Args extends unknown[] = unknown[]> = (
  ctx: ValueMethodContext<T>,
  ...args: Args
) => unknown;

type ValueMethods<T> = Record<string, ValueMethodFn<T, never[]>>;
type NoMethods = Record<never, never>;

type BoundValueMethod<T, Methods, Fn> = Fn extends (
  ctx: ValueMethodContext<T>,
  ...args: infer Args
) => infer R
  ? (...args: Args) => R extends CreatedValue ? ValueInstance<T, Methods> : R
  : never;

/** Immutable data, with the methods of its definition. */
export type ValueInstance<T, Methods = NoMethods> = Readonly<T> & {
  readonly [K in keyof Methods]: BoundValueMethod<T, Methods, Methods[K]>;
};

export interface ValueDefinition<Name extends string, T, Methods = NoMethods>
  extends Schema<ValueInstance<T, Methods>> {
  readonly name: Name;
  readonly schema: Schema<T>;
  create(input: PlainData<T>): ValueInstance<T, Methods>;
  refine(
    predicate: (value: Readonly<T>) => boolean,
    message: string,
    path?: readonly (string | number)[],
  ): ValueDefinition<Name, T, Methods>;
}

/** `owner` names the definition in messages, such as `Value "Money"`. */
export function assertMethods(
  owner: string,
  schema: Schema<unknown>,
  methodNames: readonly string[],
): void {
  if (methodNames.length === 0) {
    return;
  }
  const ir = schema.toIr();
  if (ir.kind !== "object") {
    throw new Error(`${owner} needs a t.object() schema to have methods.`);
  }
  for (const methodName of methodNames) {
    if (RESERVED_METHOD_NAMES.has(methodName)) {
      throw new Error(`${owner} cannot define reserved method "${methodName}"`);
    }
    if (Object.hasOwn(ir.fields, methodName)) {
      throw new Error(`${owner} has both a field and a method named "${methodName}"`);
    }
  }
}

function buildValueDefinition<Name extends string, T, Methods extends ValueMethods<T>>(
  name: Name,
  schema: Schema<T>,
  methods: Methods,
  refinements: readonly ValueRefinement<T>[],
): ValueDefinition<Name, T, Methods> {
  type Instance = ValueInstance<T, Methods>;
  const methodEntries = Object.entries(methods) as [string, ValueMethodFn<T>][];

  function attachMethods(data: Readonly<T>): Instance {
    if (methodEntries.length === 0) {
      return data as Instance;
    }
    const context: ValueMethodContext<T> = {
      value: data,
      create: (input) => create(input) as unknown as CreatedValue,
    };
    // Not enumerable, so that storing or comparing a value uses only its data.
    const methodProperties = Object.fromEntries(
      methodEntries.map(([methodName, method]) => [
        methodName,
        { value: (...args: unknown[]) => method(context, ...args) },
      ]),
    );
    const properties = { ...Object.getOwnPropertyDescriptors(data), ...methodProperties };
    return Object.freeze(Object.create(Object.prototype, properties)) as Instance;
  }

  function parse(input: unknown): ValidationResult<Instance> {
    const parsed = schema.parse(input);
    if (!parsed.ok) {
      return parsed;
    }
    const frozen = deepFreeze(parsed.value);
    const issues = refinements
      .filter(({ predicate }) => !predicate(frozen))
      .map(({ path = [], message }) => ({ path, code: "custom_invariant", message }));
    if (issues.length > 0) {
      return { ok: false, issues };
    }
    return { ok: true, value: attachMethods(frozen) };
  }

  function create(input: PlainData<T>): Instance {
    const result = parse(input);
    if (!result.ok) {
      throw new ValueValidationError(name, result.issues);
    }
    return result.value;
  }

  return {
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
 * Defines an immutable value object. Call its methods on a value, as
 * `price.add(tax)`. A method never changes the value; to return another one, it
 * uses `create`. Use `.refine()` for every rule that the schema builders cannot
 * express.
 */
export function value<const Name extends string, S extends Schema<unknown>>(
  name: Name,
  schema: S,
): ValueDefinition<Name, Infer<S>>;
export function value<
  const Name extends string,
  S extends Schema<object>,
  Methods extends ValueMethods<Infer<S>>,
>(name: Name, schema: S, methods: Methods): ValueDefinition<Name, Infer<S>, Methods>;
export function value<
  const Name extends string,
  S extends Schema<unknown>,
  Methods extends ValueMethods<Infer<S>>,
>(name: Name, schema: S, methods?: Methods): ValueDefinition<Name, Infer<S>, Methods> {
  const resolvedMethods = (methods ?? {}) as Methods;
  assertMethods(`Value "${name}"`, schema, Object.keys(resolvedMethods));
  return buildValueDefinition(name, schema as Schema<Infer<S>>, resolvedMethods, []);
}

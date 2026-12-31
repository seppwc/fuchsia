import { isDeepEqual } from "../../schema/data-equality";
import {
  t,
  type Infer,
  type PlainData,
  type Schema,
  type ValidationIssue,
  type ValidationResult,
} from "../../schema/t";
import type { TypeIr } from "../../schema/type-ir";
import { deepFreeze } from "../freeze";
import { createPickableErrors, type DeclaredErrors } from "../results/declared-errors";
import { err, ok, type Err, type Ok } from "../results/result";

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
  /** What `tryCreate()` returns if the rule is broken. Without one, it throws. */
  readonly error?: string;
}

/** Names the error of a rule that a caller can break. */
export interface NamedRule<ErrorName extends string> {
  readonly error: ErrorName;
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

/** A value that contains this one calls its `equals()` too, so it must accept the same data. */
interface CustomEquals<T> {
  readonly equals?: (ctx: ValueMethodContext<T>, other: T) => boolean;
}

type BoundValueMethod<T, Methods, Fn> = Fn extends (
  ctx: ValueMethodContext<T>,
  ...args: infer Args
) => infer R
  ? (...args: Args) => R extends CreatedValue ? ValueInstance<T, Methods> : R
  : never;

type NotAnObject = string | number | boolean | null | undefined | Date | readonly unknown[];

/** Only objects have methods. A field or a method of the definition named `equals` comes first. */
type EqualsMethod<T, Methods> = T extends NotAnObject
  ? unknown
  : "equals" extends keyof T | keyof Methods
    ? unknown
    : {
        /** Whether `other` has the same data. */
        equals(other: PlainData<T>): boolean;
      };

/** Immutable data, with `equals()` and the methods of its definition. */
export type ValueInstance<T, Methods = NoMethods> = Readonly<T> & {
  readonly [K in keyof Methods]: BoundValueMethod<T, Methods, Methods[K]>;
} & EqualsMethod<T, Methods>;

type ErrorsNamed<ErrorName extends string> = Readonly<Record<ErrorName, Schema<void>>>;
type FailureNamed<ErrorName extends string> = ErrorName extends string
  ? Err<ErrorName, void>
  : never;

export interface ValueDefinition<
  Name extends string,
  T,
  Methods = NoMethods,
  ErrorName extends string = never,
> extends Schema<ValueInstance<T, Methods>> {
  readonly name: Name;
  readonly schema: Schema<T>;
  /** The errors of the rules that have one, for an aggregate, a factory, or an operation. */
  readonly errors: DeclaredErrors<ErrorsNamed<ErrorName>>;
  create(input: PlainData<T>): ValueInstance<T, Methods>;
  /**
   * Returns the value, or the failure of the first broken rule. Throws like `create()` if
   * that rule has no error, or if the input does not match the schema.
   */
  tryCreate(input: PlainData<T>): Ok<ValueInstance<T, Methods>> | FailureNamed<ErrorName>;
  refine(
    predicate: (value: Readonly<T>) => boolean,
    message: string,
    path?: readonly (string | number)[],
  ): ValueDefinition<Name, T, Methods, ErrorName>;
  refine<const NewError extends string>(
    predicate: (value: Readonly<T>) => boolean,
    rule: NamedRule<NewError>,
  ): ValueDefinition<Name, T, Methods, ErrorName | NewError>;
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

/** What the schema and the rules say about an input. */
type Checked<T> =
  | { readonly data: Readonly<T>; readonly broken: readonly ValueRefinement<T>[] }
  | { readonly issues: readonly ValidationIssue[] };

function toIssue<T>({ message, path = [] }: ValueRefinement<T>): ValidationIssue {
  return { path, code: "custom_invariant", message };
}

function collectErrors<T>(refinements: readonly ValueRefinement<T>[]): Record<string, Schema<void>> {
  return Object.fromEntries(
    refinements.flatMap(({ error }) => (error === undefined ? [] : [[error, t.void()]])),
  );
}

/** The schema that each value was created with, which tells whether two are of the same kind. */
const schemaByValue = new WeakMap<object, Schema<unknown>>();

/** Uses the `equals()` of a value, which its definition may have replaced. */
function compareValues(left: object, right: object): boolean | undefined {
  const schema = schemaByValue.get(left);
  const isSameKind = schema !== undefined && schema === schemaByValue.get(right);
  return isSameKind && "equals" in left && typeof left.equals === "function"
    ? Boolean(left.equals(right))
    : undefined;
}

function isPlainObject(data: unknown): data is object {
  return (
    typeof data === "object" && data !== null && Object.getPrototypeOf(data) === Object.prototype
  );
}

/** `builtInMethods` give way to a field or a method of the definition with the same name. */
export function buildValueDefinition<
  Name extends string,
  T,
  Methods extends ValueMethods<T>,
  ErrorName extends string,
>(
  name: Name,
  schema: Schema<T>,
  methods: Methods,
  refinements: readonly ValueRefinement<T>[] = [],
  builtInMethods: ValueMethods<T> = {},
): ValueDefinition<Name, T, Methods, ErrorName> {
  type Instance = ValueInstance<T, Methods>;
  function bindMethods(unbound: ValueMethods<T>, data: Readonly<T>): PropertyDescriptorMap {
    const context: ValueMethodContext<T> = {
      value: data,
      create: (input) => create(input) as unknown as CreatedValue,
    };
    // Not enumerable, so that storing or comparing a value uses only its data.
    return Object.fromEntries(
      (Object.entries(unbound) as [string, ValueMethodFn<T>][]).map(([methodName, method]) => [
        methodName,
        { value: (...args: unknown[]) => method(context, ...args) },
      ]),
    );
  }

  function attachMethods(data: Readonly<T>): Instance {
    if (!isPlainObject(data)) {
      return data as Instance;
    }
    const properties = {
      ...bindMethods(builtInMethods, data),
      ...Object.getOwnPropertyDescriptors(data),
      ...bindMethods(methods, data),
    };
    const instance = Object.freeze(Object.create(Object.prototype, properties)) as Instance & object;
    schemaByValue.set(instance, schema);
    return instance;
  }

  function check(input: unknown): Checked<T> {
    const parsed = schema.parse(input);
    if (!parsed.ok) {
      return { issues: parsed.issues };
    }
    const data = deepFreeze(parsed.value);
    return { data, broken: refinements.filter(({ predicate }) => !predicate(data)) };
  }

  function parse(input: unknown): ValidationResult<Instance> {
    const checked = check(input);
    if ("issues" in checked) {
      return { ok: false, issues: checked.issues };
    }
    const { data, broken } = checked;
    return broken.length > 0
      ? { ok: false, issues: broken.map(toIssue) }
      : { ok: true, value: attachMethods(data) };
  }

  function create(input: PlainData<T>): Instance {
    const result = parse(input);
    if (!result.ok) {
      throw new ValueValidationError(name, result.issues);
    }
    return result.value;
  }

  function tryCreate(input: PlainData<T>): Ok<Instance> | FailureNamed<ErrorName> {
    const checked = check(input);
    const error = "issues" in checked ? undefined : checked.broken[0]?.error;
    return error === undefined
      ? ok(create(input))
      : (err(error, undefined) as FailureNamed<ErrorName>);
  }

  function refine(
    predicate: (value: Readonly<T>) => boolean,
    messageOrRule: string | NamedRule<string>,
    path?: readonly (string | number)[],
  ): ValueDefinition<Name, T, Methods, string> {
    const rule =
      typeof messageOrRule === "string"
        ? { message: messageOrRule, path }
        : { message: messageOrRule.error, error: messageOrRule.error };
    return buildValueDefinition(
      name,
      schema,
      methods,
      [...refinements, { predicate, ...rule }],
      builtInMethods,
    );
  }

  return {
    name,
    schema,
    errors: createPickableErrors(
      `Value "${name}"`,
      collectErrors(refinements) as ErrorsNamed<ErrorName>,
    ),
    parse,
    create,
    tryCreate,
    refine: refine as ValueDefinition<Name, T, Methods, ErrorName>["refine"],
    toIr(): TypeIr {
      return schema.toIr();
    },
  };
}

/**
 * Defines an immutable value object. Call its methods on a value, as
 * `price.add(tax)`. An object also has `price.equals(other)`. A method never changes the value; to return another one, it
 * uses `create`. Use `.refine()` for every rule that the schema builders cannot
 * express. Give a rule that a caller can break an error, and create the value
 * with `tryCreate()`.
 */
export function value<const Name extends string, S extends Schema<unknown>>(
  name: Name,
  schema: S,
): ValueDefinition<Name, Infer<S>>;
export function value<
  const Name extends string,
  S extends Schema<object>,
  Methods extends ValueMethods<Infer<S>>,
>(
  name: Name,
  schema: S,
  methods: Methods & CustomEquals<Infer<S>>,
): ValueDefinition<Name, Infer<S>, Methods>;
export function value<
  const Name extends string,
  S extends Schema<unknown>,
  Methods extends ValueMethods<Infer<S>>,
>(name: Name, schema: S, methods?: Methods): ValueDefinition<Name, Infer<S>, Methods> {
  const resolvedMethods = (methods ?? {}) as Methods;
  assertMethods(`Value "${name}"`, schema, Object.keys(resolvedMethods));
  return buildValueDefinition(name, schema as Schema<Infer<S>>, resolvedMethods, [], {
    equals({ value: data }, other: unknown) {
      const parsed = schema.parse(other);
      return parsed.ok && isDeepEqual(data, parsed.value, compareValues);
    },
  });
}

import type { FailFn } from "../domain/aggregate";
import type { Err, Ok } from "../domain/result";
import { isSchema, type Infer, type Schema } from "../schema/t";
import { isPort, type InferPortMethods, type Port, type PortKind, type ReadPort } from "./ports";
import { isRoleSet, matchesAccess, type ActorLike, type PublicAccess, type RoleSet } from "./roles";

export interface Actor extends ActorLike {
  readonly id: string;
  readonly role: string;
}

export interface GuardLike<TInput = Record<string, unknown>, TSubject = unknown> {
  readonly kind: "guard";
  readonly input: Schema<TInput>;
  readonly __subject?: TSubject;
}

export type OperationAccess<TGuardInput = Record<string, unknown>, TSubject = unknown> =
  | PublicAccess
  | RoleSet<string>
  | GuardLike<TGuardInput, TSubject>;

export type SubjectOf<TAccess> =
  TAccess extends GuardLike<unknown, infer TSubject> ? TSubject : undefined;

export type ActorOf<TAccess> = TAccess extends PublicAccess ? Actor | null : Actor;

export type BoundUses<TUses> = {
  readonly [K in keyof TUses]: InferPortMethods<TUses[K]>;
};

export type CommandUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: Port<InferPortMethods<TUses[K]>, PortKind>;
};

export type QueryUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: ReadPort<InferPortMethods<TUses[K]>>;
};

export type PortStub<TMethods> = {
  readonly [K in keyof TMethods]?:
    | TMethods[K]
    | (TMethods[K] extends (...args: never[]) => Promise<infer R>
        ? R
        : TMethods[K] extends (...args: never[]) => infer R
          ? R
          : never);
};

export type ExampleGiven<TUses> = {
  readonly [K in keyof TUses]?: PortStub<InferPortMethods<TUses[K]>>;
};

export type BuiltinExampleError =
  | "unauthenticated"
  | "forbidden"
  | "notFound"
  | "invalidInput"
  | "conflict";

export type ExampleExpect<
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
> =
  | { readonly output: TOutput }
  | {
      readonly error: Extract<keyof TErrors, string> | BuiltinExampleError;
      readonly data?: unknown;
    };

export interface OperationExample<
  TInput,
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
> {
  readonly name: string;
  readonly input: TInput;
  readonly actor?: Actor | null;
  readonly given?: ExampleGiven<TUses>;
  readonly expect: ExampleExpect<TOutput, TErrors>;
}

export type OperationResult<
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
> =
  | Ok<TOutput>
  | {
      [K in Extract<keyof TErrors, string>]: Err<K, Infer<TErrors[K]>>;
    }[Extract<keyof TErrors, string>];

export interface OperationRunContext<
  TInput,
  TActor extends Actor | null,
  TSubject,
  TUses extends Record<string, unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TOutput = unknown,
> {
  readonly input: TInput;
  readonly actor: TActor;
  readonly subject: TSubject;
  readonly uses: TUses;
  readonly ok: (value: TOutput) => Ok<TOutput>;
  readonly fail: FailFn<TErrors>;
}

export interface OperationConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<unknown>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
> {
  readonly access: TAccess;
  readonly input: TInputSchema;
  readonly output: TOutputSchema;
  readonly errors: TErrors;
  readonly uses: TUses;
  run(
    ctx: OperationRunContext<
      Infer<TInputSchema>,
      ActorOf<TAccess>,
      SubjectOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      Infer<TOutputSchema>
    >,
  ):
    | Promise<OperationResult<Infer<TOutputSchema>, TErrors>>
    | OperationResult<Infer<TOutputSchema>, TErrors>;
  readonly examples: readonly OperationExample<
    Infer<TInputSchema>,
    Infer<TOutputSchema>,
    TErrors,
    TUses
  >[];
}

export type CommandConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<unknown>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends CommandUsesConstraint<TUses>,
> = OperationConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>;

export type QueryConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<unknown>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
> = OperationConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>;

export interface OperationDef<
  TKind extends "command" | "query",
  TAccess extends OperationAccess = OperationAccess,
  TInput = unknown,
  TOutput = unknown,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: TKind;
  readonly access: TAccess;
  readonly input: Schema<TInput>;
  readonly output: Schema<TOutput>;
  readonly errors: Readonly<TErrors>;
  readonly uses: Readonly<TUses>;
  run(
    ctx: OperationRunContext<
      TInput,
      ActorOf<TAccess>,
      SubjectOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      TOutput
    >,
  ): Promise<OperationResult<TOutput, TErrors>> | OperationResult<TOutput, TErrors>;
  readonly examples: readonly OperationExample<TInput, TOutput, TErrors, TUses>[];
}

export type CommandDefinition<
  TAccess extends OperationAccess = OperationAccess,
  TInput = unknown,
  TOutput = unknown,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  TUses = Record<string, Port<unknown, PortKind>>,
> = OperationDef<"command", TAccess, TInput, TOutput, TErrors, TUses>;

export type QueryDefinition<
  TAccess extends OperationAccess = OperationAccess,
  TInput = unknown,
  TOutput = unknown,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  TUses = Record<string, ReadPort<unknown>>,
> = OperationDef<"query", TAccess, TInput, TOutput, TErrors, TUses>;

export type OperationDefinition = {
  readonly kind: "command" | "query";
  readonly access: OperationAccess;
  readonly input: Schema<unknown>;
  readonly output: Schema<unknown>;
  readonly errors: Readonly<Record<string, Schema<unknown>>>;
  readonly uses: Readonly<Record<string, Port<unknown, PortKind>>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run(ctx: any): Promise<unknown> | unknown;
  readonly examples: readonly OperationExample<
    unknown,
    unknown,
    Record<string, Schema<unknown>>,
    Record<string, Port<unknown, PortKind>>
  >[];
};

export type AccessEvaluationResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: "unauthenticated" | "forbidden" };

export function evaluateOperationAccess(
  access: OperationAccess,
  actor: Actor | null | undefined,
): AccessEvaluationResult {
  if (access === "public") {
    return { allowed: true };
  }
  if (isGuardLike(access)) {
    throw new Error("Guard access is not supported yet.");
  }
  if (!actor) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!matchesAccess(access, actor)) {
    return { allowed: false, reason: "forbidden" };
  }
  return { allowed: true };
}

function isGuardLike(value: unknown): value is GuardLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value as { kind: unknown }).kind === "guard"
  );
}

function validateAccess(kind: "command" | "query", access: unknown): void {
  if (access === "public" || isRoleSet(access) || isGuardLike(access)) {
    return;
  }
  throw new Error(`${kind}() requires access to be "public", a RoleSet, or a guard.`);
}

function validateOperationMetadata(
  kind: "command" | "query",
  config: {
    readonly access: unknown;
    readonly input: unknown;
    readonly output: unknown;
    readonly errors: unknown;
    readonly uses: unknown;
    readonly run: unknown;
    readonly examples: unknown;
  },
): void {
  validateAccess(kind, config.access);

  if (!isSchema(config.input)) {
    throw new Error(`${kind}() requires a valid input schema.`);
  }
  if (!isSchema(config.output)) {
    throw new Error(`${kind}() requires a valid output schema.`);
  }
  if (typeof config.errors !== "object" || config.errors === null) {
    throw new Error(`${kind}() requires an errors object.`);
  }
  for (const [errorName, schema] of Object.entries(config.errors)) {
    if (!isSchema(schema)) {
      throw new Error(`${kind}() error "${errorName}" must be a valid schema.`);
    }
  }

  if (typeof config.uses !== "object" || config.uses === null) {
    throw new Error(`${kind}() requires a uses object.`);
  }
  for (const [useName, portValue] of Object.entries(config.uses)) {
    if (!isPort(portValue)) {
      throw new Error(`${kind}() uses.${useName} must be a port or readPort.`);
    }
    if (kind === "query" && portValue.kind !== "read") {
      throw new Error(`query() uses.${useName} must be a readPort (write ports are forbidden).`);
    }
  }

  if (typeof config.run !== "function") {
    throw new Error(`${kind}() requires a run function.`);
  }

  if (!Array.isArray(config.examples) || config.examples.length === 0) {
    throw new Error(`${kind}() requires at least one example in examples.`);
  }
  for (const example of config.examples) {
    if (
      typeof example !== "object" ||
      example === null ||
      typeof (example as { name?: unknown }).name !== "string" ||
      (example as { name: string }).name.trim().length === 0
    ) {
      throw new Error(`${kind}() each example must have a non-empty name.`);
    }
  }
}

export function command<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<unknown>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends CommandUsesConstraint<TUses>,
>(
  config: CommandConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>,
): CommandDefinition<TAccess, Infer<TInputSchema>, Infer<TOutputSchema>, TErrors, TUses> {
  validateOperationMetadata("command", config);

  return Object.freeze({
    kind: "command",
    access: config.access,
    input: config.input as Schema<Infer<TInputSchema>>,
    output: config.output as Schema<Infer<TOutputSchema>>,
    errors: Object.freeze({ ...config.errors }),
    uses: Object.freeze({ ...config.uses }),
    run: config.run,
    examples: Object.freeze([...config.examples]),
  });
}

export function query<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<unknown>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
>(
  config: QueryConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>,
): QueryDefinition<TAccess, Infer<TInputSchema>, Infer<TOutputSchema>, TErrors, TUses> {
  validateOperationMetadata("query", config);

  return Object.freeze({
    kind: "query",
    access: config.access,
    input: config.input as Schema<Infer<TInputSchema>>,
    output: config.output as Schema<Infer<TOutputSchema>>,
    errors: Object.freeze({ ...config.errors }),
    uses: Object.freeze({ ...config.uses }),
    run: config.run,
    examples: Object.freeze([...config.examples]),
  });
}

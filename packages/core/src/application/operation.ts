import type { AggregateInstance } from "../domain/aggregate";
import type { DomainEvent } from "../domain/event";
import type { Fail } from "../domain/failures";
import type { Err, Ok } from "../domain/result";
import type { Infer, Schema } from "../schema/t";
import type { OperationMethod } from "../schema/type-ir";
import { findFieldsUnfitForUrl } from "../schema/url-input";
import {
  assertErrors,
  assertExamples,
  assertHandler,
  assertSchema,
  assertSunset,
  assertUses,
} from "./definition-checks";
import { isGuard, type GuardDefinition, type GuardAccess } from "./guard";
import type { BuiltinError } from "./outcome";
import type { InferPortMethods, Port, PortKind, ReadPort } from "./ports";
import type { InferBoundPortMethods } from "./repository";
import { isRoleSet, matchesAccess, type Actor, type PublicAccess, type RoleSet } from "./roles";

export type { Actor };

export type OperationAccess<
  TGuardInput = unknown,
  TResource = unknown,
  TGuardUses = Record<string, Port<unknown, PortKind>>,
  TRoles extends GuardAccess = GuardAccess,
> =
  | PublicAccess
  | RoleSet<string>
  | GuardDefinition<TRoles, TGuardInput, TResource, TGuardUses>;

export type GuardInputOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, infer TGuardInput, unknown, Record<string, Port<unknown, PortKind>>>
    ? TGuardInput
    : unknown;

export type GuardUsesOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, unknown, unknown, infer TGuardUses>
    ? TGuardUses
    : Record<never, never>;

export type ResourceOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, unknown, infer TResource, Record<string, Port<unknown, PortKind>>>
    ? TResource
    : undefined;

export type ActorOf<TAccess> =
  TAccess extends PublicAccess
    ? Actor | null
    : TAccess extends GuardDefinition<infer TRoles, unknown, unknown, Record<string, Port<unknown, PortKind>>>
      ? TRoles extends PublicAccess
        ? Actor | null
        : Actor
      : Actor;

export type BoundUses<TUses> = {
  readonly [K in keyof TUses]: InferBoundPortMethods<TUses[K]>;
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

export type ExampleGiven<TUses, TAccess = OperationAccess> = {
  readonly [K in keyof TUses | keyof GuardUsesOf<TAccess>]?: PortStub<
    InferPortMethods<(TUses & GuardUsesOf<TAccess>)[K]>
  >;
};

export type BuiltinExampleError = Exclude<BuiltinError, "internal">;

type SavedStateOf<TMethods> = unknown extends TMethods
  ? unknown
  : TMethods extends { save(aggregate: AggregateInstance<infer State>): Promise<void> }
    ? State
    : never;

/** The state types that the repositories in `uses` can save. */
export type SavedState<TUses> = {
  [K in keyof TUses]: SavedStateOf<InferBoundPortMethods<TUses[K]>>;
}[keyof TUses];

export type ExampleExpect<
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
  TUses = unknown,
> =
  | {
      readonly output: TOutput;
      /**
       * The aggregate state the command saved, or `null` if it saved nothing.
       * Required when `uses` has a repository that can save.
       */
      readonly saved?: SavedState<TUses> | null;
      /** Every event of the saved aggregate, in order. Defaults to none. */
      readonly events?: readonly DomainEvent[];
    }
  | {
      readonly error: Extract<keyof TErrors, string> | BuiltinExampleError;
      readonly data?: unknown;
    };

export interface OperationExample<
  TInput,
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
  TAccess = OperationAccess,
> {
  readonly name: string;
  readonly input: TInput;
  readonly actor?: Actor | null;
  readonly given?: ExampleGiven<TUses, TAccess>;
  readonly expect: ExampleExpect<TOutput, TErrors, TUses>;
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
  TResource,
  TUses extends Record<string, unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TOutput = unknown,
> {
  readonly input: TInput;
  readonly actor: TActor;
  readonly resource: TResource;
  readonly uses: TUses;
  readonly ok: (value: TOutput) => Ok<TOutput>;
  readonly fail: Fail<TErrors>;
}

export interface OperationConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
> {
  readonly access: TAccess;
  readonly input: TInputSchema;
  readonly output: TOutputSchema;
  readonly errors: TErrors;
  readonly uses: TUses;
  /**
   * The day you plan to remove the operation, such as `"2027-06-01"`. Clients are
   * told, and it keeps working until you delete it.
   */
  readonly sunset?: string;
  run(
    ctx: OperationRunContext<
      Infer<TInputSchema>,
      ActorOf<TAccess>,
      ResourceOf<TAccess>,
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
    TUses,
    TAccess
  >[];
}

export type CommandConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends CommandUsesConstraint<TUses>,
> = OperationConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>;

export type QueryConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
> = OperationConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses> & {
  /**
   * How to call the query over HTTP. The default, `"GET"`, puts the input in the
   * query string, so its fields must be plain values or arrays of them. Use
   * `"POST"` for other input, and for input that is long or must not be logged.
   */
  readonly method?: OperationMethod;
};

export interface OperationDef<
  TKind extends "command" | "query",
  TAccess extends OperationAccess = OperationAccess,
  TInput = unknown,
  TOutput = unknown,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: TKind;
  readonly method: OperationMethod;
  readonly access: TAccess;
  readonly input: Schema<TInput>;
  readonly output: Schema<TOutput>;
  readonly errors: Readonly<TErrors>;
  readonly uses: Readonly<TUses>;
  readonly sunset?: string;
  run(
    ctx: OperationRunContext<
      TInput,
      ActorOf<TAccess>,
      ResourceOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      TOutput
    >,
  ): Promise<OperationResult<TOutput, TErrors>> | OperationResult<TOutput, TErrors>;
  readonly examples: readonly OperationExample<TInput, TOutput, TErrors, TUses, TAccess>[];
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
  readonly method: OperationMethod;
  readonly access: OperationAccess;
  readonly input: Schema<unknown>;
  readonly output: Schema<unknown>;
  readonly errors: Readonly<Record<string, Schema<unknown>>>;
  readonly uses: Readonly<Record<string, Port<unknown, PortKind>>>;
  readonly sunset?: string;
   
  run(ctx: any): Promise<unknown> | unknown;
  readonly examples: readonly OperationExample<
    unknown,
    unknown,
    Record<string, Schema<unknown>>,
    Record<string, Port<unknown, PortKind>>
  >[];
};

export function isOperation(value: unknown): value is OperationDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value.kind === "command" || value.kind === "query")
  );
}

type OperationConfigShape = Omit<OperationDefinition, "kind" | "method">;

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
  const requiredRoles = isGuard(access) ? access.access : access;
  if (requiredRoles === "public") {
    return { allowed: true };
  }
  if (!actor) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!matchesAccess(requiredRoles, actor)) {
    return { allowed: false, reason: "forbidden" };
  }
  return { allowed: true };
}

export function assertAccess(owner: string, access: unknown): void {
  if (access !== "public" && !isRoleSet(access) && !isGuard(access)) {
    throw new Error(`${owner}() requires access to be "public", a RoleSet, or a guard.`);
  }
}

function defineOperation<TConfig extends OperationConfigShape>(
  kind: "command" | "query",
  method: OperationMethod,
  config: TConfig,
) {
  assertAccess(kind, config.access);
  assertSchema(kind, "input", config.input);
  assertSchema(kind, "output", config.output);
  assertErrors(kind, config.errors);
  assertUses(kind, config.uses, kind === "query" ? "read" : "write");
  assertHandler(kind, "run", config.run);
  assertExamples(kind, config.examples);
  assertSunset(kind, config.sunset);

  return Object.freeze({
    kind,
    method,
    access: config.access,
    input: config.input,
    output: config.output,
    errors: Object.freeze({ ...config.errors }),
    uses: Object.freeze({ ...config.uses }),
    ...(config.sunset === undefined ? {} : { sunset: config.sunset }),
    run: config.run,
    examples: Object.freeze([...config.examples]),
  });
}

/** Changes state. Load an aggregate, call one of its actions, and save it. */
export function command<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends CommandUsesConstraint<TUses>,
>(
  config: CommandConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>,
): CommandDefinition<TAccess, Infer<TInputSchema>, Infer<TOutputSchema>, TErrors, TUses> {
  return defineOperation("command", "POST", config) as unknown as CommandDefinition<
    TAccess,
    Infer<TInputSchema>,
    Infer<TOutputSchema>,
    TErrors,
    TUses
  >;
}

/** Reads state through `readPort()`s only. Called with `GET`, unless `method` is `"POST"`. */
export function query<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
>(
  config: QueryConfig<TAccess, TInputSchema, TOutputSchema, TErrors, TUses>,
): QueryDefinition<TAccess, Infer<TInputSchema>, Infer<TOutputSchema>, TErrors, TUses> {
  const { method = "GET" } = config;
  if (method !== "GET" && method !== "POST") {
    throw new Error('query() requires method to be "GET" or "POST".');
  }
  const definition = defineOperation("query", method, config);
  const unfitFields = method === "GET" ? findFieldsUnfitForUrl(config.input.toIr()) : [];
  if (unfitFields.length > 0) {
    throw new Error(
      `query() cannot take ${unfitFields.map((name) => `"${name}"`).join(", ")} from a URL. ` +
        'Use plain values or arrays of them, or set method: "POST".',
    );
  }
  return definition as unknown as QueryDefinition<
    TAccess,
    Infer<TInputSchema>,
    Infer<TOutputSchema>,
    TErrors,
    TUses
  >;
}

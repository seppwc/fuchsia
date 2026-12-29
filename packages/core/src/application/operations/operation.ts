import type { AggregateInstance } from "../../domain/aggregates/aggregate-types";
import type { DomainEvent } from "../../domain/events/event";
import type { Fail } from "../../domain/results/failures";
import type { Ok } from "../../domain/results/result";
import type { Infer, PlainData, Schema } from "../../schema/t";
import type { OperationMethod } from "../../schema/type-ir";
import { findFieldsUnfitForUrl } from "../../schema/url-input";
import {
  assertExamples,
  assertHandler,
  assertOperationSchema,
  assertSunset,
  assertUses,
} from "../definition-checks";
import {
  assertAccess,
  type ActorOf,
  type GuardInputOf,
  type OperationAccess,
  type ResourceOf,
} from "../access/access";
import type { Actor } from "../access/roles";
import type { BuiltinExampleError, ExampleGiven } from "../examples";
import type { OperationResult } from "../outcome";
import type { Port, PortKind, ReadPort } from "../ports/ports";
import type { InferBoundPortMethods } from "../ports/repository";
import type { BoundUses, CommandUsesConstraint, QueryUsesConstraint } from "../ports/uses";

type SavedStateOf<TMethods> = unknown extends TMethods
  ? unknown
  : TMethods extends { save(aggregate: AggregateInstance<infer State>): Promise<void> }
    ? PlainData<State>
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
      readonly output: PlainData<TOutput>;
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
  readonly input: PlainData<TInput>;
  readonly actor?: Actor | null;
  readonly given?: ExampleGiven<TUses, TAccess>;
  readonly expect: ExampleExpect<TOutput, TErrors, TUses>;
}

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
  readonly ok: (value: PlainData<TOutput>) => Ok<TOutput>;
  readonly fail: Fail<TErrors>;
}

/** What callers of an operation see: what goes in, what comes out, and how it can fail. */
export interface OperationSchema<
  TInputSchema extends Schema<unknown> = Schema<unknown>,
  TOutputSchema extends Schema<unknown> = Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
> {
  readonly input: TInputSchema;
  readonly output: TOutputSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Readonly<TErrors>;
}

export interface OperationConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TOutputSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
> {
  readonly access: TAccess;
  readonly schema: OperationSchema<TInputSchema, TOutputSchema, TErrors>;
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
  readonly schema: OperationSchema<Schema<TInput>, Schema<TOutput>, TErrors>;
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
  readonly schema: OperationSchema;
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

function defineOperation<TConfig extends OperationConfigShape>(
  kind: "command" | "query",
  method: OperationMethod,
  config: TConfig,
) {
  assertAccess(kind, config.access);
  assertOperationSchema(kind, config.schema);
  assertUses(kind, config.uses, kind === "query" ? "read" : "write");
  assertHandler(kind, "run", config.run);
  assertExamples(kind, config.examples);
  assertSunset(kind, config.sunset);

  return Object.freeze({
    kind,
    method,
    access: config.access,
    schema: Object.freeze(config.schema),
    uses: Object.freeze({ ...config.uses }),
    ...(config.sunset === undefined ? {} : { sunset: config.sunset }),
    run: config.run,
    examples: Object.freeze([...config.examples]),
  });
}

/** Changes state. Load an aggregate, change it with its actions, and save it. */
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
  const unfitFields = method === "GET" ? findFieldsUnfitForUrl(config.schema.input.toIr()) : [];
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

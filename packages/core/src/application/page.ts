import type { FailFn } from "../domain/aggregate";
import type { Ok } from "../domain/result";
import { isSchema, type Infer, type Schema } from "../schema/t";
import { isGuard } from "./guard";
import {
  type Actor,
  type ActorOf,
  type BoundUses,
  type BuiltinExampleError,
  type ExampleGiven,
  type GuardInputOf,
  type OperationAccess,
  type OperationResult,
  type QueryUsesConstraint,
  type SubjectOf,
} from "./operation";
import { isPort, type Port, type PortKind, type ReadPort } from "./ports";
import { isRoleSet } from "./roles";

export interface TemplateRenderer {
  /** Receives the contents of the page's template file, not its path. */
  render(template: string, data: unknown): Promise<string> | string;
}

export interface Renderer<View = unknown> {
  render(view: View): Promise<string> | string;
}

export type PageExampleExpect<
  TData,
  TErrors extends Record<string, Schema<unknown>>,
> =
  | { readonly contains: string }
  | { readonly data: TData }
  | {
      readonly error: Extract<keyof TErrors, string> | BuiltinExampleError;
      readonly data?: unknown;
    };

export interface PageExample<
  TInput,
  TData,
  TErrors extends Record<string, Schema<unknown>>,
  TUses,
  TAccess = OperationAccess,
> {
  readonly name: string;
  readonly input: TInput;
  readonly actor?: Actor | null;
  readonly given?: ExampleGiven<TUses, TAccess>;
  readonly expect: PageExampleExpect<TData, TErrors>;
}

export interface PageLoadContext<
  TInput,
  TActor extends Actor | null,
  TSubject,
  TUses extends Record<string, unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TData = unknown,
> {
  readonly input: TInput;
  readonly actor: TActor;
  readonly subject: TSubject;
  readonly uses: TUses;
  readonly ok: (value: TData) => Ok<TData>;
  readonly fail: FailFn<TErrors>;
}

export type PageRenderOption<TData, TView = unknown> =
  | {
      /**
       * Path to the template file, relative to the page file. Pages passed
       * directly to `serve()`, `runExamples()`, or `PageExecutor` need an
       * absolute path or a `file:` URL.
       */
      readonly template: string | URL;
      readonly view?: never;
    }
  | { readonly template?: never; readonly view: (data: TData) => TView };

export type PageConfig<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TDataSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
  TView = unknown,
> = {
  readonly access: TAccess;
  readonly input: TInputSchema;
  readonly data: TDataSchema;
  readonly errors?: TErrors;
  readonly uses: TUses;
  load(
    ctx: PageLoadContext<
      Infer<TInputSchema>,
      ActorOf<TAccess>,
      SubjectOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      Infer<TDataSchema>
    >,
  ):
    | Promise<OperationResult<Infer<TDataSchema>, TErrors>>
    | OperationResult<Infer<TDataSchema>, TErrors>;
  readonly examples: readonly PageExample<
    Infer<TInputSchema>,
    Infer<TDataSchema>,
    TErrors,
    TUses,
    TAccess
  >[];
} & PageRenderOption<Infer<TDataSchema>, TView>;

export interface PageDef<
  TAccess extends OperationAccess = OperationAccess,
  TInput = unknown,
  TData = unknown,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  TUses = Record<string, ReadPort<unknown>>,
  TView = unknown,
> {
  readonly kind: "page";
  readonly access: TAccess;
  readonly input: Schema<TInput>;
  readonly data: Schema<TData>;
  readonly errors: Readonly<TErrors>;
  readonly uses: Readonly<TUses>;
  readonly template?: string | URL;
  readonly view?: (data: TData) => TView;
  load(
    ctx: PageLoadContext<
      TInput,
      ActorOf<TAccess>,
      SubjectOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      TData
    >,
  ): Promise<OperationResult<TData, TErrors>> | OperationResult<TData, TErrors>;
  readonly examples: readonly PageExample<TInput, TData, TErrors, TUses, TAccess>[];
}

export type PageDefinition = {
  readonly kind: "page";
  readonly access: OperationAccess;
  readonly input: Schema<unknown>;
  readonly data: Schema<unknown>;
  readonly errors: Readonly<Record<string, Schema<unknown>>>;
  readonly uses: Readonly<Record<string, Port<unknown, PortKind>>>;
  readonly template?: string | URL;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly view?: (data: any) => unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  load(ctx: any): Promise<unknown> | unknown;
  readonly examples: readonly PageExample<
    unknown,
    unknown,
    Record<string, Schema<unknown>>,
    Record<string, Port<unknown, PortKind>>
  >[];
};

export function isPage(value: unknown): value is PageDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "page"
  );
}

function validatePageAccess(access: unknown): void {
  if (access === "public" || isRoleSet(access) || isGuard(access)) {
    return;
  }
  throw new Error('page() requires access to be "public", a RoleSet, or a guard.');
}

function isTemplateReference(template: unknown): template is string | URL {
  return typeof template === "string" || template instanceof URL;
}

function validatePageMetadata(config: {
  readonly access: unknown;
  readonly input: unknown;
  readonly data: unknown;
  readonly errors?: unknown;
  readonly uses: unknown;
  readonly template?: unknown;
  readonly view?: unknown;
  readonly load: unknown;
  readonly examples: unknown;
}): void {
  validatePageAccess(config.access);

  if (!isSchema(config.input)) {
    throw new Error("page() requires a valid input schema.");
  }
  if (!isSchema(config.data)) {
    throw new Error("page() requires a valid data schema.");
  }
  if (config.errors !== undefined) {
    if (typeof config.errors !== "object" || config.errors === null) {
      throw new Error("page() requires errors to be an object.");
    }
    for (const [errorName, schema] of Object.entries(config.errors)) {
      if (!isSchema(schema)) {
        throw new Error(`page() error "${errorName}" must be a valid schema.`);
      }
    }
  }

  if (typeof config.uses !== "object" || config.uses === null) {
    throw new Error("page() requires a uses object.");
  }
  for (const [useName, portValue] of Object.entries(config.uses)) {
    if (!isPort(portValue)) {
      throw new Error(`page() uses.${useName} must be a readPort.`);
    }
    if (portValue.kind !== "read") {
      throw new Error(`page() uses.${useName} must be a readPort (write ports are forbidden).`);
    }
  }

  const hasTemplate = isTemplateReference(config.template);
  const hasView = typeof config.view === "function";
  if (hasTemplate === hasView) {
    throw new Error("page() requires exactly one of template or view.");
  }

  if (typeof config.load !== "function") {
    throw new Error("page() requires a load function.");
  }

  if (!Array.isArray(config.examples) || config.examples.length === 0) {
    throw new Error("page() requires at least one example in examples.");
  }
  for (const example of config.examples) {
    if (
      typeof example !== "object" ||
      example === null ||
      typeof (example as { name?: unknown }).name !== "string" ||
      (example as { name: string }).name.trim().length === 0
    ) {
      throw new Error("page() each example must have a non-empty name.");
    }
  }
}

export function page<
  TAccess extends OperationAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TDataSchema extends Schema<unknown>,
  TUses extends QueryUsesConstraint<TUses>,
  TErrors extends Record<string, Schema<unknown>> = Record<never, never>,
  TView = unknown,
>(
  config: PageConfig<TAccess, TInputSchema, TDataSchema, TErrors, TUses, TView>,
): PageDef<TAccess, Infer<TInputSchema>, Infer<TDataSchema>, TErrors, TUses, TView> {
  validatePageMetadata(config);

  const base = {
    kind: "page" as const,
    access: config.access,
    input: config.input as Schema<Infer<TInputSchema>>,
    data: config.data as Schema<Infer<TDataSchema>>,
    errors: Object.freeze({ ...(config.errors ?? {}) }) as Readonly<TErrors>,
    uses: Object.freeze({ ...config.uses }),
    load: config.load,
    examples: Object.freeze([...config.examples]),
  };

  if (isTemplateReference(config.template)) {
    return Object.freeze({
      ...base,
      template: config.template,
    });
  }

  return Object.freeze({
    ...base,
    view: config.view,
  });
}

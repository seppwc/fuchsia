import type { Fail } from "../../domain/results/failures";
import type { Ok } from "../../domain/results/result";
import type { Infer, PlainData, Schema } from "../../schema/t";
import {
  assertErrors,
  assertExamples,
  assertHandler,
  assertSchema,
  assertUses,
} from "../definition-checks";
import {
  assertAccess,
  type ActorOf,
  type CallerAccess,
  type GuardInputOf,
  type OperationAccess,
  type ResourceOf,
} from "../access/access";
import type { Actor } from "../access/roles";
import type { BoundUses, QueryUsesConstraint } from "../ports/uses";
import type { BuiltinExampleError, ExampleGiven } from "../examples";
import type { OperationResult } from "../outcome";
import type { Port, PortKind, ReadPort } from "../ports/ports";

/** The form field that carries the CSRF token. */
export const CSRF_FIELD = "_csrf";

/** What a page needs to render, besides its data. */
export interface PageRenderContext {
  /**
   * Send it as the `_csrf` field of a form that posts to a command. It is `null`
   * without a session, when it is not needed. Templates add it by themselves.
   */
  readonly csrfToken: string | null;
}

export interface TemplateLoader {
  /** Returns the contents of the file that a page's `template` refers to. */
  load(template: string | URL): Promise<string>;
}

export interface TemplateRenderer {
  /** Receives the contents of the page's template file, not its path. */
  render(
    template: string,
    data: unknown,
    context: PageRenderContext,
  ): Promise<string> | string;
}

export interface Renderer<View = unknown> {
  /**
   * The package that pages build their views with, such as `preact`. `fuchsia check` lets pages
   * import it, and no other package. Write it as a string, because the check does not run the app.
   */
  readonly library?: string;
  render(view: View): Promise<string> | string;
}

export type PageExampleExpect<
  TData,
  TErrors extends Record<string, Schema<unknown>>,
> =
  | { readonly contains: string }
  | { readonly data: PlainData<TData> }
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
  readonly input: PlainData<TInput>;
  readonly actor?: Actor | null;
  readonly given?: ExampleGiven<TUses, TAccess>;
  readonly expect: PageExampleExpect<TData, TErrors>;
}

export interface PageLoadContext<
  TInput,
  TActor extends Actor | null,
  TResource,
  TUses extends Record<string, unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TData = unknown,
> {
  readonly input: TInput;
  readonly actor: TActor;
  readonly resource: TResource;
  readonly uses: TUses;
  readonly ok: (value: PlainData<TData>) => Ok<TData>;
  readonly fail: Fail<TErrors>;
}

export type PageRenderOption<TData, TView = unknown> =
  | {
      /**
       * Path to the template file, relative to the page file. A page that is not
       * loaded from a contexts directory needs a `file:` URL.
       */
      readonly template: string | URL;
      readonly view?: never;
    }
  | { readonly template?: never; readonly view: (data: TData, context: PageRenderContext) => TView };

export type PageConfig<
  TAccess extends CallerAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TDataSchema extends Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>>,
  TUses extends QueryUsesConstraint<TUses>,
  TView = unknown,
> = {
  readonly access: TAccess;
  readonly input: TInputSchema;
  readonly data: TDataSchema;
  readonly errors: TErrors;
  readonly uses: TUses;
  load(
    ctx: PageLoadContext<
      Infer<TInputSchema>,
      ActorOf<TAccess>,
      ResourceOf<TAccess>,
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
  TAccess extends CallerAccess = CallerAccess,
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
  readonly view?: (data: TData, context: PageRenderContext) => TView;
  load(
    ctx: PageLoadContext<
      TInput,
      ActorOf<TAccess>,
      ResourceOf<TAccess>,
      BoundUses<TUses>,
      TErrors,
      TData
    >,
  ): Promise<OperationResult<TData, TErrors>> | OperationResult<TData, TErrors>;
  readonly examples: readonly PageExample<TInput, TData, TErrors, TUses, TAccess>[];
}

export type PageDefinition = {
  readonly kind: "page";
  readonly access: CallerAccess;
  readonly input: Schema<unknown>;
  readonly data: Schema<unknown>;
  readonly errors: Readonly<Record<string, Schema<unknown>>>;
  readonly uses: Readonly<Record<string, Port<unknown, PortKind>>>;
  readonly template?: string | URL;
   
  readonly view?: (data: any, context: PageRenderContext) => unknown;
   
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

function isTemplateReference(template: unknown): template is string | URL {
  return typeof template === "string" || template instanceof URL;
}

/**
 * Serves HTML at `GET /<context>/<page>`. `load` reads the data, and either a
 * `template` file or a `view` renders it.
 */
export function page<
  TAccess extends CallerAccess,
  TInputSchema extends Schema<GuardInputOf<TAccess>>,
  TDataSchema extends Schema<unknown>,
  TUses extends QueryUsesConstraint<TUses>,
  TErrors extends Record<string, Schema<unknown>>,
  TView = unknown,
>(
  config: PageConfig<TAccess, TInputSchema, TDataSchema, TErrors, TUses, TView>,
): PageDef<TAccess, Infer<TInputSchema>, Infer<TDataSchema>, TErrors, TUses, TView> {
  assertAccess("page", config.access);
  assertSchema("page", "input", config.input);
  assertSchema("page", "data", config.data);
  assertErrors("page", config.errors);
  assertUses("page", config.uses, "read");
  if (isTemplateReference(config.template) === (typeof config.view === "function")) {
    throw new Error("page() requires exactly one of template or view.");
  }
  assertHandler("page", "load", config.load);
  assertExamples("page", config.examples);

  const base = {
    kind: "page" as const,
    access: config.access,
    input: config.input as Schema<Infer<TInputSchema>>,
    data: config.data as Schema<Infer<TDataSchema>>,
    errors: Object.freeze({ ...config.errors }),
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

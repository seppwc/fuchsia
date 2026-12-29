import { createCallContext } from "../call-context";
import {
  EntryPointGate,
  identifyCall,
  type Authenticate,
  type EntryPointCall,
  type IdentifiedCall,
} from "../entry-point";
import { outcomeOf, runActivity, type ActivityHooks } from "../activity";
import { builtinFailure, toOutcome, type Failure } from "../outcome";
import type {
  PageDefinition,
  PageRenderContext,
  Renderer,
  TemplateLoader,
  TemplateRenderer,
} from "./page";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { PortAdapter, PortKind } from "../ports/ports";

export type PageOutcome =
  | { readonly ok: true; readonly html: string; readonly data: unknown }
  | Failure;

const NO_SESSION: PageRenderContext = Object.freeze({ csrfToken: null });

export interface PageExecutorOptions<TView = unknown> extends ActivityHooks {
  readonly pages: Readonly<Record<string, PageDefinition>>;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly authenticate?: Authenticate;
  /** Required, with `templateRenderer`, for pages that use `template`. */
  readonly templateLoader?: TemplateLoader;
  readonly templateRenderer?: TemplateRenderer;
  /** Required for pages that use `view`. */
  readonly renderer?: Renderer<TView>;
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
}

/** Runs pages without HTTP. */
export class PageExecutor<TView = unknown> {
  private readonly gate: EntryPointGate<PageDefinition>;
  private readonly adapters: AdapterRegistry;
  private readonly options: PageExecutorOptions<TView>;

  constructor(options: PageExecutorOptions<TView>) {
    this.adapters = new AdapterRegistry(options.adapters);
    this.gate = new EntryPointGate({
      label: "Page",
      definitions: options.pages,
      schemaOf: (definition) => definition,
      adapters: this.adapters,
      authenticate: options.authenticate,
    });
    this.options = options;
  }

  async execute(
    request: EntryPointCall,
    context: PageRenderContext = NO_SESSION,
  ): Promise<PageOutcome> {
    const call = identifyCall(request);
    const { name, requestId, headers } = call;
    const reportError = (error: unknown) => this.options.onError?.(error, call);
    try {
      return await runActivity(
        this.options,
        reportError,
        { kind: "page", name, requestId, headers },
        () => this.admitAndRender(call, context),
        outcomeOf,
      );
    } catch (error) {
      reportError(error);
      return builtinFailure("internal");
    }
  }

  private async admitAndRender(
    call: IdentifiedCall,
    context: PageRenderContext,
  ): Promise<PageOutcome> {
    const admission = await this.gate.admit(call);
    if (!admission.admitted) {
      return admission.failure;
    }
    const { definition, context: loadContext } = admission;
    const uses = this.adapters.bindUses(definition.uses, createCallContext(call));
    const outcome = toOutcome(
      { output: definition.data, errors: definition.errors },
      await definition.load({ ...loadContext, uses }),
    );
    if (!outcome.ok) {
      return outcome;
    }
    const html = await this.renderPage(call.name, definition, outcome.data, context);
    return { ok: true, html, data: outcome.data };
  }

  private async renderPage(
    pageName: string,
    { template, view }: PageDefinition,
    data: unknown,
    context: PageRenderContext,
  ): Promise<string> {
    const { templateLoader, templateRenderer, renderer } = this.options;

    if (template !== undefined) {
      if (!templateLoader || !templateRenderer) {
        throw new Error(
          `PageExecutor requires a templateLoader and a templateRenderer for page "${pageName}".`,
        );
      }
      return templateRenderer.render(await templateLoader.load(template), data, context);
    }

    if (!view) {
      throw new Error(`Page "${pageName}" has neither template nor view.`);
    }
    if (!renderer) {
      throw new Error(`PageExecutor requires a renderer for view page "${pageName}".`);
    }
    return renderer.render(view(data, context) as TView);
  }
}

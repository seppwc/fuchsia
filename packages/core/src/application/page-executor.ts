import { EntryPointGate, type Authenticate, type EntryPointCall } from "./entry-point";
import { builtinFailure, toOutcome, type Failure } from "./outcome";
import type { PageDefinition, Renderer, TemplateLoader, TemplateRenderer } from "./page";
import { AdapterRegistry, type PortAdapter, type PortKind } from "./ports";

export type PageOutcome =
  | { readonly ok: true; readonly html: string; readonly data: unknown }
  | Failure;

export interface PageExecutorOptions<TView = unknown> {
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
  private readonly options: PageExecutorOptions<TView>;

  constructor(options: PageExecutorOptions<TView>) {
    this.gate = new EntryPointGate({
      label: "Page",
      definitions: options.pages,
      adapters: new AdapterRegistry(options.adapters),
      authenticate: options.authenticate,
    });
    this.options = options;
  }

  async execute(call: EntryPointCall): Promise<PageOutcome> {
    try {
      const admission = await this.gate.admit(call);
      if (!admission.admitted) {
        return admission.failure;
      }
      const { definition, context } = admission;
      const outcome = toOutcome(
        { output: definition.data, errors: definition.errors },
        await definition.load(context),
      );
      if (!outcome.ok) {
        return outcome;
      }
      const html = await this.renderPage(call.name, definition, outcome.data);
      return { ok: true, html, data: outcome.data };
    } catch (error) {
      this.options.onError?.(error, call);
      return builtinFailure("internal");
    }
  }

  private async renderPage(
    pageName: string,
    { template, view }: PageDefinition,
    data: unknown,
  ): Promise<string> {
    const { templateLoader, templateRenderer, renderer } = this.options;

    if (template !== undefined) {
      if (!templateLoader || !templateRenderer) {
        throw new Error(
          `PageExecutor requires a templateLoader and a templateRenderer for page "${pageName}".`,
        );
      }
      return templateRenderer.render(await templateLoader.load(template), data);
    }

    if (!view) {
      throw new Error(`Page "${pageName}" has neither template nor view.`);
    }
    if (!renderer) {
      throw new Error(`PageExecutor requires a renderer for view page "${pageName}".`);
    }
    return renderer.render(view(data) as TView);
  }
}

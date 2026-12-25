import { readFile } from "node:fs/promises";
import { ok } from "../domain/result";
import { resolveTemplatePath } from "../node/template-file";
import type { ValidationIssue } from "../schema/t";
import { guardDeny, isGuard, isGuardDeny, type GuardDenyReason } from "./guard";
import { evaluateOperationAccess, type Actor } from "./operation";
import { createOperationFailFn, mapOperationOutcome } from "./operation-result";
import type { PageDefinition, Renderer, TemplateRenderer } from "./page";
import { bindUsesRecord, type PortAdapter, type PortKind } from "./ports";

export interface PageCall {
  readonly pageName: string;
  readonly input: unknown;
  readonly actor?: Actor | null;
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>;
}

export interface PageAuthPort {
  resolveActor(call: PageCall): Promise<Actor | null> | Actor | null;
}

export type PageSuccessOutcome = {
  readonly status: 200;
  readonly html: string;
  readonly data: unknown;
};

export type PageErrorOutcome =
  | {
      readonly status: 400;
      readonly error: "invalidInput";
      readonly data: { readonly issues: readonly ValidationIssue[] };
    }
  | { readonly status: 401; readonly error: "unauthenticated" }
  | { readonly status: 403; readonly error: "forbidden" }
  | { readonly status: 404; readonly error: "notFound" }
  | {
      readonly status: 422;
      readonly error: string;
      readonly data: unknown;
    }
  | { readonly status: 500; readonly error: "internal" };

export type PageOutcome = PageSuccessOutcome | PageErrorOutcome;

export interface PageExecutorOptions<TView = unknown> {
  readonly pages:
    | ReadonlyMap<string, PageDefinition>
    | Readonly<Record<string, PageDefinition>>;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly auth?: PageAuthPort;
  readonly templateRenderer?: TemplateRenderer;
  readonly renderer?: Renderer<TView>;
  readonly onError?: (error: unknown, call: PageCall) => void;
}

export class PageExecutor<TView = unknown> {
  private readonly pages: ReadonlyMap<string, PageDefinition>;
  private readonly boundUsesByPage: ReadonlyMap<string, Record<string, unknown>>;
  private readonly boundGuardUsesByPage: ReadonlyMap<string, Record<string, unknown>>;
  private readonly templatePathByPage: ReadonlyMap<string, string>;
  private readonly auth?: PageAuthPort;
  private readonly templateRenderer?: TemplateRenderer;
  private readonly renderer?: Renderer<TView>;
  private readonly onError?: (error: unknown, call: PageCall) => void;

  constructor(options: PageExecutorOptions<TView>) {
    this.pages =
      options.pages instanceof Map
        ? options.pages
        : new Map(Object.entries(options.pages));

    const adaptersByToken = new Map<symbol, unknown>();
    for (const entry of options.adapters ?? []) {
      adaptersByToken.set(entry.port.token, entry.implementation);
    }

    const boundUsesMap = new Map<string, Record<string, unknown>>();
    const boundGuardUsesMap = new Map<string, Record<string, unknown>>();
    const templatePathMap = new Map<string, string>();
    for (const [pageName, pageDef] of this.pages) {
      if (pageDef.template !== undefined) {
        templatePathMap.set(pageName, resolveTemplatePath(pageDef.template));
      }
      boundUsesMap.set(
        pageName,
        bindUsesRecord(`Page "${pageName}"`, pageDef.uses, adaptersByToken),
      );
      if (isGuard(pageDef.access)) {
        boundGuardUsesMap.set(
          pageName,
          bindUsesRecord(
            `Guard on page "${pageName}"`,
            pageDef.access.uses,
            adaptersByToken,
          ),
        );
      }
    }

    this.boundUsesByPage = boundUsesMap;
    this.boundGuardUsesByPage = boundGuardUsesMap;
    this.templatePathByPage = templatePathMap;
    this.auth = options.auth;
    this.templateRenderer = options.templateRenderer;
    this.renderer = options.renderer;
    this.onError = options.onError;
  }

  async execute(call: PageCall): Promise<PageOutcome> {
    try {
      const pageDef = this.pages.get(call.pageName);
      if (!pageDef) {
        return { status: 404, error: "notFound" };
      }

      const actor = this.auth ? await this.auth.resolveActor(call) : (call.actor ?? null);
      const accessResult = evaluateOperationAccess(pageDef.access, actor);
      if (!accessResult.allowed) {
        return accessResult.reason === "unauthenticated"
          ? { status: 401, error: "unauthenticated" }
          : { status: 403, error: "forbidden" };
      }

      const parsedInput = pageDef.input.parse(call.input);
      if (!parsedInput.ok) {
        return {
          status: 400,
          error: "invalidInput",
          data: { issues: parsedInput.issues },
        };
      }

      let subject: unknown = undefined;
      if (isGuard(pageDef.access)) {
        const parsedGuardInput = pageDef.access.input.parse(parsedInput.value);
        if (!parsedGuardInput.ok) {
          return {
            status: 400,
            error: "invalidInput",
            data: { issues: parsedGuardInput.issues },
          };
        }
        const guardUses = this.boundGuardUsesByPage.get(call.pageName) ?? {};
        const guardResult = await pageDef.access.check({
          actor: actor as Actor,
          input: parsedGuardInput.value,
          uses: guardUses,
          deny: guardDeny,
        });
        if (isGuardDeny(guardResult)) {
          return mapGuardDenyPageOutcome(guardResult.reason);
        }
        subject = guardResult;
      }

      const fail = createOperationFailFn(pageDef.errors);
      const uses = this.boundUsesByPage.get(call.pageName) ?? {};
      const result = await pageDef.load({
        input: parsedInput.value,
        actor,
        subject,
        uses,
        ok,
        fail,
      });

      const mapped = mapOperationOutcome(
        { output: pageDef.data, errors: pageDef.errors },
        result,
      );
      if (!mapped.body.ok) {
        if (mapped.status === 422) {
          return { status: 422, error: mapped.body.error, data: mapped.body.data };
        }
        return { status: 500, error: "internal" };
      }

      const data = mapped.body.data;
      const html = await this.renderPage(call.pageName, pageDef, data);
      return { status: 200, html, data };
    } catch (error) {
      this.onError?.(error, call);
      return { status: 500, error: "internal" };
    }
  }

  private async renderPage(
    pageName: string,
    pageDef: PageDefinition,
    data: unknown,
  ): Promise<string> {
    const templatePath = this.templatePathByPage.get(pageName);
    if (templatePath !== undefined) {
      if (!this.templateRenderer) {
        throw new Error(
          `PageExecutor requires a templateRenderer to render template page "${pageName}".`,
        );
      }
      const templateSource = await readFile(templatePath, "utf8");
      return await this.templateRenderer.render(templateSource, data);
    }

    if (typeof pageDef.view === "function") {
      if (!this.renderer) {
        throw new Error(
          `PageExecutor requires a renderer to render view page "${pageName}".`,
        );
      }
      const viewValue = pageDef.view(data) as TView;
      return await this.renderer.render(viewValue);
    }

    throw new Error(`Page "${pageName}" has neither template nor view.`);
  }
}

function mapGuardDenyPageOutcome(reason: GuardDenyReason): PageErrorOutcome {
  if (reason === "notFound") {
    return { status: 404, error: "notFound" };
  }
  if (reason === "unauthenticated") {
    return { status: 401, error: "unauthenticated" };
  }
  return { status: 403, error: "forbidden" };
}

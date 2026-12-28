import type { PageDefinition } from "../../application/pages/page";
import type { PageExecutor } from "../../application/pages/page-executor";
import { ContextLayout } from "../../layout/layout";
import { parseSearchParamsInput } from "../requests/query-input";
import type { FailureResponder } from "../responses/failure-responder";
import { htmlResponse, httpStatusOf, NOT_CACHED } from "../responses/responses";
import { issueCsrfToken } from "../session/csrf";
import type { SessionStore } from "../session/session-store";
import type { Route, RouteMatch } from "./route";

/** `GET /<context>/<page>`, with the kebab-case names of the files. */
export class PageRoute<TView> implements Route {
  private readonly pages: ReadonlyMap<string, PageDefinition>;

  constructor(
    pages: Readonly<Record<string, PageDefinition>>,
    private readonly executor: PageExecutor<TView>,
    private readonly options: {
      readonly failureResponder: FailureResponder<TView>;
      readonly session?: SessionStore;
    },
  ) {
    this.pages = new Map(Object.entries(pages));
  }

  match(method: string, url: URL): RouteMatch | null {
    const [, contextSlug, pageSlug, ...rest] = url.pathname.split("/");
    if (method !== "GET" || rest.length > 0) {
      return null;
    }
    const name = ContextLayout.parsePagePath(
      `${contextSlug}/pages/${pageSlug}.page.ts`,
    )?.pageName;
    const definition = name === undefined ? undefined : this.pages.get(name);
    if (name === undefined || !definition) {
      return null;
    }
    return {
      name,
      respond: async (request) => {
        const { failureResponder, session } = this.options;
        const csrfToken = issueCsrfToken(session, request.headers);
        const outcome = await this.executor.execute(
          {
            name,
            input: parseSearchParamsInput(url.searchParams, definition.input.toIr()),
            headers: request.headers,
          },
          { csrfToken },
        );
        if (!outcome.ok) {
          return failureResponder.respond(request, httpStatusOf(outcome), outcome);
        }
        return htmlResponse(200, outcome.html, csrfToken === null ? {} : NOT_CACHED);
      },
    };
  }
}

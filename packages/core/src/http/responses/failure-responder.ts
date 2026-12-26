import type { IncomingMessage, ServerResponse } from "node:http";
import type { Failure } from "../../application/outcome";
import type { PageDefinition } from "../../application/pages/page";
import type { PageExecutor } from "../../application/pages/page-executor";
import { sendHtml, sendJson } from "./responses";

const SAMPLE_INPUT = { status: 404, error: "notFound" };

function assertErrorPage(name: string, page: PageDefinition | undefined): void {
  if (!page) {
    throw new Error(`serve() option errorPage names "${name}", which is not a page.`);
  }
  if (page.access !== "public") {
    throw new Error(`Error page "${name}" must have access: "public".`);
  }
  if (!page.input.parse(SAMPLE_INPUT).ok) {
    throw new Error(
      `Error page "${name}" must accept the input { status: t.int(), error: t.string() }.`,
    );
  }
}

/** Shows failures to browsers as the error page, and to everything else as JSON. */
export class FailureResponder<TView> {
  constructor(
    private readonly executor: PageExecutor<TView>,
    pages: Readonly<Record<string, PageDefinition>>,
    private readonly errorPage: string | undefined,
  ) {
    if (errorPage !== undefined) {
      assertErrorPage(errorPage, pages[errorPage]);
    }
  }

  async send(
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    failure: Failure,
  ): Promise<void> {
    if (this.errorPage !== undefined && req.headers.accept?.includes("text/html")) {
      const outcome = await this.executor.execute({
        name: this.errorPage,
        input: { status, error: failure.error },
        headers: req.headers,
      });
      if (outcome.ok) {
        sendHtml(res, status, outcome.html);
        return;
      }
    }
    sendJson(res, status, failure);
  }
}

import type { Failure } from "../../application/outcome";
import type { PageDefinition } from "../../application/pages/page";
import type { PageExecutor } from "../../application/pages/page-executor";
import { readHeader, type HttpResponse } from "../http-message";
import type { ReceivedRequest } from "../requests/received-request";
import { htmlResponse, jsonResponse } from "./responses";

const SAMPLE_INPUT = { status: 404, error: "notFound" };

function assertErrorPage(name: string, page: PageDefinition | undefined): void {
  if (!page) {
    throw new Error(`App option errorPage names "${name}", which is not a page.`);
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

  async respond(
    { headers, context }: ReceivedRequest,
    status: number,
    failure: Failure,
  ): Promise<HttpResponse> {
    if (this.errorPage !== undefined && readHeader(headers, "accept")?.includes("text/html")) {
      const outcome = await this.executor.execute({
        name: this.errorPage,
        input: { status, error: failure.error },
        headers,
        ...context,
      });
      if (outcome.ok) {
        return htmlResponse(status, outcome.html);
      }
    }
    return jsonResponse(status, failure);
  }
}

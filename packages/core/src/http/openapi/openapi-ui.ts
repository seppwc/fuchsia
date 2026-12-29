export interface OpenApiPage {
  /** The name of the app. */
  readonly title: string;
  /** To send as `x-csrf-token` with commands. `null` if the visitor has no session. */
  readonly csrfToken: string | null;
}

/** Shows the OpenAPI document to people. `@fuchsiajs/api-explorer` and `@fuchsiajs/swagger` have one. */
export interface OpenApiUi {
  /**
   * Returns the HTML of `/openapi`. It finds the document at `openapi.json`, and the
   * `assets` at `openapi/<file>`. Links without a `/` at the start also work
   * behind a proxy that adds a prefix.
   */
  renderPage(page: OpenApiPage): string;
  /** The paths of the scripts and styles of the page, by the file name in their URL. */
  readonly assets: Readonly<Record<string, string>>;
}

import type { OpenApiDocument } from "fuchsiajs/runtime";
import { createContextTabs } from "./context-tabs";
import { element } from "./element";
import { readOperations } from "./operation";
import type { Credentials } from "./operation-request";
import { renderOperation } from "./operation-view";

const DOCUMENT_URL = "openapi.json";

async function loadDocument(): Promise<OpenApiDocument> {
  const response = await fetch(DOCUMENT_URL);
  if (!response.ok) {
    throw new Error(`"${DOCUMENT_URL}" answered with status ${response.status}.`);
  }
  return (await response.json()) as OpenApiDocument;
}

function renderField(label: string, input: HTMLInputElement): HTMLLabelElement {
  return element("label", {}, element("span", {}, label), input);
}

function showExplorer(explorer: HTMLElement, openApiDocument: OpenApiDocument): void {
  const { info } = openApiDocument;
  const search = element("input", { type: "search" });
  const token = element("input", { type: "password", autocomplete: "off" });
  const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  const readCredentials = (): Credentials => ({ csrfToken, bearerToken: token.value.trim() });

  const contextTabs = createContextTabs(readOperations(openApiDocument), (operation) =>
    renderOperation(operation, readCredentials),
  );
  const showLinked = (): void => {
    search.value = "";
    contextTabs.search("");
    contextTabs.showLinked(decodeURIComponent(location.hash.slice(1)));
  };
  search.addEventListener("input", () => contextTabs.search(search.value));
  addEventListener("hashchange", showLinked);

  explorer.replaceChildren(
    element(
      "header",
      {},
      element("h1", {}, info.title, " ", element("small", {}, info.version)),
      element("a", { href: DOCUMENT_URL }, "OpenAPI document"),
    ),
    element(
      "div",
      { class: "tools" },
      renderField("Find an operation", search),
      renderField("Bearer token, if the app needs one", token),
    ),
    ...contextTabs.elements,
  );
  showLinked();
}

const explorer = document.querySelector("main");
if (!explorer) {
  throw new Error("The page has no <main>.");
}
try {
  showExplorer(explorer, await loadDocument());
} catch (error) {
  explorer.replaceChildren(
    element("p", { class: "failure", role: "alert" }, `Could not load the operations. ${String(error)}`),
  );
}

import type { OpenApiDocument } from "fuchsiajs";
import { element } from "./element";
import { readOperations, type Operation } from "./operation";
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

function groupByContext(operations: readonly Operation[]): ReadonlyMap<string, Operation[]> {
  const groups = new Map<string, Operation[]>();
  for (const operation of operations) {
    groups.set(operation.context, [...(groups.get(operation.context) ?? []), operation]);
  }
  return groups;
}

function renderField(label: string, input: HTMLInputElement): HTMLLabelElement {
  return element("label", {}, element("span", {}, label), input);
}

function filterOperations(sections: readonly HTMLElement[], search: string): void {
  const searchText = search.trim().toLowerCase();
  for (const section of sections) {
    const operations = [...section.querySelectorAll("details")];
    for (const operation of operations) {
      operation.hidden = !operation.id.toLowerCase().includes(searchText);
    }
    section.hidden = operations.every(({ hidden }) => hidden);
  }
}

function openLinkedOperation(): void {
  const linked = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (linked instanceof HTMLDetailsElement) {
    linked.open = true;
    linked.scrollIntoView();
  }
}

function renderExplorer(openApiDocument: OpenApiDocument): readonly HTMLElement[] {
  const { info } = openApiDocument;
  const search = element("input", { type: "search" });
  const token = element("input", { type: "password", autocomplete: "off" });
  const csrfToken = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  const readCredentials = (): Credentials => ({ csrfToken, bearerToken: token.value.trim() });

  const sections = [...groupByContext(readOperations(openApiDocument))].map(
    ([context, operations]) =>
      element(
        "section",
        { class: "context" },
        element("h2", {}, context),
        ...operations.map((operation) => renderOperation(operation, readCredentials)),
      ),
  );
  search.addEventListener("input", () => filterOperations(sections, search.value));

  return [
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
    ...sections,
  ];
}

const explorer = document.getElementById("explorer");
try {
  explorer?.replaceChildren(...renderExplorer(await loadDocument()));
  openLinkedOperation();
  addEventListener("hashchange", openLinkedOperation);
} catch (error) {
  explorer?.replaceChildren(
    element("p", { class: "failure", role: "alert" }, `Could not load the operations. ${String(error)}`),
  );
}

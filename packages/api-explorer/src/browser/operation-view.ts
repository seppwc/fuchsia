import { element } from "./element";
import type { Operation } from "./operation";
import { createOperationRequest, type Credentials } from "./operation-request";
import { createSample } from "./sample-input";
import { describeSchema } from "./schema-text";

const JSON_INDENT = 2;

function formatBody(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, JSON_INDENT);
  } catch {
    return text;
  }
}

async function send(
  operation: Operation,
  inputText: string,
  credentials: Credentials,
): Promise<{ readonly summary: string; readonly body: string; readonly isOk: boolean }> {
  const { url, init } = createOperationRequest(operation, inputText, credentials);
  const startedAt = performance.now();
  const response = await fetch(url, init);
  const body = formatBody(await response.text());
  const duration = Math.round(performance.now() - startedAt);
  return { summary: `${response.status} in ${duration} ms`, body, isOk: response.ok };
}

function describeError(error: unknown): string {
  return error instanceof SyntaxError
    ? `The input is not valid JSON. ${error.message}`
    : `The request failed. ${String(error)}`;
}

function renderForm(operation: Operation, readCredentials: () => Credentials): HTMLFormElement {
  const sample = JSON.stringify(createSample(operation.input, new Date()), null, JSON_INDENT);
  const inputId = `input-${operation.name}`;
  const input = element("textarea", {
    id: inputId,
    rows: String(sample.split("\n").length),
    spellcheck: "false",
  });
  input.value = sample;
  const button = element("button", { type: "submit" }, `Run ${operation.kind}`);
  const result = element("div", { class: "result", role: "status" });
  const form = element(
    "form",
    {},
    element("label", { for: inputId }, "Input as JSON"),
    input,
    button,
    result,
  );

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const { summary, body, isOk } = await send(operation, input.value, readCredentials());
      result.replaceChildren(
        element("p", { class: isOk ? "success" : "failure" }, summary),
        element("pre", { tabindex: "0" }, body),
      );
    } catch (error) {
      result.replaceChildren(element("p", { class: "failure" }, describeError(error)));
    } finally {
      button.disabled = false;
    }
  });
  return form;
}

function renderSchema(title: string, text: string): HTMLElement {
  return element(
    "section",
    {},
    element("h3", {}, title),
    element("pre", { tabindex: "0" }, text),
  );
}

function renderDetails(operation: Operation, readCredentials: () => Credentials): HTMLElement {
  const { input, output, errors, sunset } = operation;
  const errorText = errors
    .map(({ name, data }) => (data.not ? name : `${name}: ${describeSchema(data)}`))
    .join("\n");
  return element(
    "div",
    { class: "details" },
    element(
      "div",
      {},
      ...(sunset === undefined
        ? []
        : [element("p", { class: "failure" }, `Will be removed on ${sunset}.`)]),
      renderSchema("Input", describeSchema(input)),
      renderSchema("Output", describeSchema(output)),
      ...(errors.length === 0 ? [] : [renderSchema("Errors", errorText)]),
    ),
    renderForm(operation, readCredentials),
  );
}

/** An operation that unfolds. Its id is its name, so that a link can point to it. */
export function renderOperation(
  operation: Operation,
  readCredentials: () => Credentials,
): HTMLDetailsElement {
  const { name, kind, method, sunset } = operation;
  const view = element(
    "details",
    { id: name },
    element(
      "summary",
      {},
      element("span", { class: `kind ${kind}` }, kind),
      element("code", { class: sunset === undefined ? "name" : "name deprecated" }, name),
      element("span", { class: "method" }, method),
    ),
  );
  // Created when first opened, which keeps the page fast in an app with many operations.
  view.addEventListener("toggle", () => view.append(renderDetails(operation, readCredentials)), {
    once: true,
  });
  return view;
}

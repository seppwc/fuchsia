import { element } from "./element";
import type { Operation } from "./operation";

const FIRST = 0;

/** The operations of each context, of which one is shown at a time, or all that a search finds. */
export interface ContextTabs {
  readonly elements: readonly HTMLElement[];
  /** Shows the matches of every context. Without a text, shows the selected tab again. */
  search(text: string): void;
  /** Shows what a link points to: a context, or an operation, which it also opens. */
  showLinked(id: string): void;
}

interface Tab {
  readonly context: string;
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
}

function groupByContext(operations: readonly Operation[]): ReadonlyMap<string, Operation[]> {
  const groups = new Map<string, Operation[]>();
  for (const operation of operations) {
    groups.set(operation.context, [...(groups.get(operation.context) ?? []), operation]);
  }
  return groups;
}

function createTab(context: string, operations: readonly HTMLElement[]): Tab {
  const buttonId = `tab-${context}`;
  const panelId = `panel-${context}`;
  return {
    context,
    button: element(
      "button",
      { type: "button", role: "tab", id: buttonId, "aria-controls": panelId },
      context,
    ),
    panel: element(
      "section",
      { role: "tabpanel", id: panelId, "aria-labelledby": buttonId },
      element("h2", {}, context),
      ...operations,
    ),
  };
}

/** The index that a key moves to in a row of tabs, or `null` for another key. */
export function indexAfterKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return FIRST;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function createContextTabs(
  operations: readonly Operation[],
  renderOperation: (operation: Operation) => HTMLDetailsElement,
): ContextTabs {
  const tabs = [...groupByContext(operations)].map(([context, contextOperations]) =>
    createTab(context, contextOperations.map(renderOperation)),
  );
  const tabList = element(
    "div",
    { role: "tablist", "aria-label": "Contexts" },
    ...tabs.map(({ button }) => button),
  );
  let selected: Tab | undefined = tabs[FIRST];

  function select(tab: Tab | undefined): void {
    selected = tab;
    for (const { button, panel } of tabs) {
      const isSelected = button === tab?.button;
      button.setAttribute("aria-selected", String(isSelected));
      button.tabIndex = isSelected ? 0 : -1;
      panel.hidden = !isSelected;
    }
  }

  function search(text: string): void {
    const searchText = text.trim().toLowerCase();
    tabList.hidden = searchText !== "";
    for (const { panel } of tabs) {
      const views = [...panel.querySelectorAll("details")];
      for (const view of views) {
        view.hidden = !view.id.toLowerCase().includes(searchText);
      }
      panel.hidden = views.every(({ hidden }) => hidden);
    }
    if (searchText === "") {
      select(selected);
    }
  }

  function showLinked(id: string): void {
    const view = document.getElementById(id);
    const tab = tabs.find(({ context, panel }) => context === id || panel.contains(view));
    if (!tab) {
      return;
    }
    select(tab);
    if (view instanceof HTMLDetailsElement) {
      view.open = true;
      view.scrollIntoView();
    }
  }

  tabs.forEach((tab, index) => {
    tab.button.addEventListener("click", () => {
      select(tab);
      // Keeps the tab after a reload, without a step in the history for each one.
      history.replaceState(null, "", `#${tab.context}`);
    });
    tab.button.addEventListener("keydown", (event) => {
      const next = tabs[indexAfterKey(event.key, index, tabs.length) ?? index];
      if (next && next !== tab) {
        event.preventDefault();
        next.button.focus();
        next.button.click();
      }
    });
  });
  select(selected);

  return { elements: [tabList, ...tabs.map(({ panel }) => panel)], search, showLinked };
}

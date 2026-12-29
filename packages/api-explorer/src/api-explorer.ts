import { fileURLToPath } from "node:url";
import type { OpenApiPage, OpenApiUi } from "fuchsiajs";

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (character) => HTML_ENTITIES[character] ?? character);
}

function renderPage({ title, csrfToken }: OpenApiPage): string {
  const csrfMeta =
    csrfToken === null ? "" : `\n    <meta name="csrf-token" content="${escapeHtml(csrfToken)}">`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">${csrfMeta}
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="data:,">
    <link rel="stylesheet" href="openapi/explorer.css">
    <script type="module" src="openapi/explorer.mjs"></script>
  </head>
  <body>
    <main id="explorer"><p>Loading…</p></main>
    <noscript><p>This page needs JavaScript.</p></noscript>
  </body>
</html>
`;
}

/** Shows the operations of an app, and calls them, for `app({ openapi: { access, ui } })`. */
export function apiExplorer(): OpenApiUi {
  return {
    renderPage,
    assets: {
      "explorer.css": fileURLToPath(new URL("../assets/explorer.css", import.meta.url)),
      // The build puts it there, which is the same path from `src/` and `dist/`.
      "explorer.mjs": fileURLToPath(new URL("../dist/browser/explorer.mjs", import.meta.url)),
    },
  };
}

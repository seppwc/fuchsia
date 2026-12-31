import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { OpenApiPage, OpenApiUi } from "fuchsiajs/runtime";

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
    <meta name="viewport" content="width=device-width, initial-scale=1">${csrfMeta}
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="data:,">
    <link rel="stylesheet" href="openapi/swagger-ui.css">
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="openapi/swagger-ui-bundle.js"></script>
    <script src="openapi/start.js"></script>
  </body>
</html>
`;
}

/** Shows the operations of an app with Swagger UI, for `app({ openapi: { access, ui } })`. */
export function swaggerUi(): OpenApiUi {
  const swaggerUiDir = dirname(
    createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"),
  );
  return {
    renderPage,
    assets: {
      "swagger-ui.css": join(swaggerUiDir, "swagger-ui.css"),
      "swagger-ui-bundle.js": join(swaggerUiDir, "swagger-ui-bundle.js"),
      "start.js": fileURLToPath(new URL("../assets/start.js", import.meta.url)),
    },
  };
}

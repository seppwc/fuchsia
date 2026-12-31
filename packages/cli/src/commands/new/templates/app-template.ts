import { VERSION } from "fuchsiajs";
import { ImportAliases } from "fuchsiajs/internal";

export interface AppFile {
  /** Relative to the app directory. */
  readonly path: string;
  readonly content: string;
}

function renderJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function renderManifest(appName: string): string {
  return renderJson({
    name: appName,
    private: true,
    type: "module",
    engines: { node: ">=22.18" },
    scripts: {
      dev: "fuchsia dev",
      check: "fuchsia check",
      build: "fuchsia build",
      start: "node dist/server.js",
    },
    dependencies: { fuchsiajs: `^${VERSION}` },
    devDependencies: {
      "@fuchsiajs/cli": `^${VERSION}`,
      "@fuchsiajs/compiler": `^${VERSION}`,
      "@types/node": "^22.0.0",
      typescript: "^5.9.3 || ^6.0.0",
    },
  });
}

const TSCONFIG = renderJson({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    types: ["node"],
    paths: ImportAliases.tsconfigPaths,
  },
  include: ["src", "rules"],
});

const GITIGNORE = `node_modules/
dist/
.env
`;

const APP_DEFINITION = `import { app } from "fuchsiajs";

export const application = app({
  contexts: new URL("./contexts", import.meta.url),
  pages: new URL("./pages", import.meta.url),
  onError: (error, call) => console.error(call.name, error),
});
`;

const SERVER_ENTRY = `import { serve } from "fuchsiajs";
import { application } from "./app.ts";

const server = await serve(application, { port: Number(process.env.PORT ?? 3000) });

console.log(\`Listening on \${server.url}\`);

process.once("SIGTERM", () => void server.close());
`;

const SAY_HELLO = `import { query, t } from "fuchsiajs";

export const sayHello = query({
  access: "public",
  schema: {
    input: t.object({ name: t.string().min(1) }),
    output: t.object({ name: t.string(), greeting: t.string() }),
    errors: {},
  },
  uses: {},
  run: ({ input, ok }) => ok({ name: input.name, greeting: "Hello" }),
  examples: [
    {
      name: "greets by name",
      input: { name: "Ada" },
      expect: { output: { name: "Ada", greeting: "Hello" } },
    },
    {
      name: "needs a name",
      input: { name: "" },
      expect: { error: "invalidInput" },
    },
  ],
});
`;

const HOME_PAGE = `import { page, t } from "fuchsiajs";

export const index = page({
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({}),
  template: "./index.html",
  examples: [
    {
      name: "links to the first query",
      input: {},
      expect: { contains: "/rpc/greeting.sayHello?name=Ada" },
    },
  ],
});
`;

function renderHomeTemplate(appName: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${appName}</title>
  </head>
  <body>
    <h1>${appName}</h1>
    <p><a href="/rpc/greeting.sayHello?name=Ada">Say hello to Ada</a></p>
  </body>
</html>
`;
}

/** A runnable app with a home page and one public query, to replace with your own. */
export function renderApp(appName: string): readonly AppFile[] {
  return [
    { path: "package.json", content: renderManifest(appName) },
    { path: "tsconfig.json", content: TSCONFIG },
    { path: ".gitignore", content: GITIGNORE },
    { path: "src/app.ts", content: APP_DEFINITION },
    { path: "src/server.ts", content: SERVER_ENTRY },
    { path: "src/pages/index.page.ts", content: HOME_PAGE },
    { path: "src/pages/index.html", content: renderHomeTemplate(appName) },
    { path: "src/contexts/greeting/operations/say-hello.op.ts", content: SAY_HELLO },
  ];
}

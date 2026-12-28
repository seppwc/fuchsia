import { VERSION } from "fuchsiajs";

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
      typescript: "^5.9.3",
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
  },
  include: ["src"],
});

const GITIGNORE = `node_modules/
dist/
.env
`;

const APP_DEFINITION = `import { app } from "fuchsiajs";

export const application = app({
  contexts: new URL("./contexts", import.meta.url),
  adapters: [],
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
  input: t.object({ name: t.string().min(1) }),
  output: t.object({ name: t.string(), greeting: t.string() }),
  errors: {},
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

/** A runnable app with one public query, to replace with your own contexts. */
export function renderApp(appName: string): readonly AppFile[] {
  return [
    { path: "package.json", content: renderManifest(appName) },
    { path: "tsconfig.json", content: TSCONFIG },
    { path: ".gitignore", content: GITIGNORE },
    { path: "src/app.ts", content: APP_DEFINITION },
    { path: "src/server.ts", content: SERVER_ENTRY },
    { path: "src/contexts/greeting/operations/say-hello.op.ts", content: SAY_HELLO },
  ];
}

export const SCAFFOLD_KINDS = Object.freeze([
  "aggregate",
  "entity",
  "factory",
  "strategy",
  "port",
  "guard",
  "command",
  "query",
  "page",
  "subscriber",
  "saga",
] as const);

export type ScaffoldKind = (typeof SCAFFOLD_KINDS)[number];

/** Kinds in `domain/`, `ports/`, and `access/`, the layers that a large context can split. */
export const KINDS_WITH_FOLDERS: readonly ScaffoldKind[] = Object.freeze([
  "aggregate",
  "entity",
  "factory",
  "strategy",
  "port",
  "guard",
] as const);

/** A subfolder of the layers of a context, such as `pricing` for `domain/pricing/`. */
export interface ScaffoldFolder {
  readonly context: string;
  readonly name: string;
}

export interface ScaffoldFile {
  /** Relative to the context directory, or to `src/` for a page outside contexts. */
  readonly path: string;
  readonly content: string;
}

/** Left unset so that `fuchsia check` fails until someone decides. */
const ACCESS_DECISION =
  '// Required: add access: roles.any("<role>") with roles from src/access/roles.ts, a guard(), or "public" if anyone may call it.';

export function toCamelCase(kebabName: string): string {
  return kebabName.replace(/-([a-z0-9])/g, (_, char: string) =>
    char.toUpperCase(),
  );
}

function toPascalCase(kebabName: string): string {
  const camelName = toCamelCase(kebabName);
  return camelName.charAt(0).toUpperCase() + camelName.slice(1);
}

function renderOperation(
  kind: "command" | "query",
  name: string,
): ScaffoldFile[] {
  return [
    {
      path: `operations/${name}.op.ts`,
      content: `import { ${kind}, t } from "fuchsiajs";

export const ${toCamelCase(name)} = ${kind}({
  ${ACCESS_DECISION}
  schema: {
    input: t.object({}),
    output: t.object({}),
    errors: {},
  },
  uses: {},
  async run({ ok }) {
    return ok({});
  },
  examples: [
    {
      name: "succeeds",
      input: {},
      expect: { output: {} },
    },
  ],
});
`,
    },
  ];
}

function renderAggregate(name: string, folder?: ScaffoldFolder): ScaffoldFile[] {
  const typeName = toPascalCase(name);
  // From a subfolder of ports/, a relative import would go up two folders.
  const aggregatePath = folder
    ? `@/${folder.context}/domain/${folder.name}/${name}.ts`
    : `../domain/${name}.ts`;
  return [
    {
      path: `domain/${name}.ts`,
      content: `import { aggregate, t } from "fuchsiajs";

export const ${typeName} = aggregate("${typeName}", {
  state: t.object({
    id: t.id("${name}"),
  }),
  errors: {},
  actions: {},
});
`,
    },
    {
      path: `ports/${name}-repository.ts`,
      content: `import { repository } from "fuchsiajs";
import { ${typeName} } from "${aggregatePath}";

export const ${typeName}Repository = repository(${typeName});
`,
    },
  ];
}

function renderEntity(name: string): ScaffoldFile[] {
  const typeName = toPascalCase(name);
  return [
    {
      path: `domain/${name}.ts`,
      content: `import { entity, t } from "fuchsiajs";

// Use ${typeName}.list as a field of the aggregate that it is part of.
export const ${typeName} = entity(
  "${typeName}",
  t.object({
    id: t.id("${name}"),
  }),
);
`,
    },
  ];
}

/** `name` is the aggregate, as in `fuchsia new factory ordering/order`. */
function renderFactory(name: string): ScaffoldFile[] {
  const typeName = toPascalCase(name);
  return [
    {
      path: `domain/${name}-factory.ts`,
      content: `import { factory, type Id } from "fuchsiajs";
import { ${typeName} } from "./${name}.ts";

export const ${typeName}Factory = factory("${typeName}Factory", {
  creates: { ${typeName} },
  errors: {},
  methods: {
    // Rename it to say how the aggregate comes to exist, such as open or fromCart.
    create({ create }, id: Id<"${name}">) {
      return create.${typeName}({ id });
    },
  },
});
`,
    },
  ];
}

function renderStrategy(name: string): ScaffoldFile[] {
  const typeName = toPascalCase(name);
  return [
    {
      path: `domain/${name}.ts`,
      content: `import { strategy, t } from "fuchsiajs";

export const ${typeName} = strategy("${typeName}", {
  input: t.object({}),
  output: t.object({}),
  variants: {
    // Name each variant after how it decides, such as flatRate or freeAboveFifty.
    standard: () => ({}),
  },
});
`,
    },
  ];
}

function renderPort(name: string): ScaffoldFile[] {
  const typeName = toPascalCase(name);
  return [
    {
      path: `ports/${name}.ts`,
      content: `import { readPort } from "fuchsiajs";

// An interface only: implement it with adapter() in adapters/.
// Use writePort() instead if a method has an effect outside the application.
export const ${typeName} = readPort<{
  findById(id: string): Promise<{ id: string } | null>;
}>("${typeName}");
`,
    },
  ];
}

function renderGuard(name: string): ScaffoldFile[] {
  return [
    {
      path: `access/${name}.ts`,
      content: `import { guard, t } from "fuchsiajs";

export const ${toCamelCase(name)} = guard({
  // Required: add access: roles.any("<role>") with roles from src/access/roles.ts, or "public" to run check() for everyone.
  input: t.object({}),
  uses: {},
  check({ deny }) {
    return deny.forbidden();
  },
});
`,
    },
  ];
}

function renderPage(name: string): ScaffoldFile[] {
  return [
    {
      path: `pages/${name}.page.ts`,
      content: `import { page, t } from "fuchsiajs";

export const ${toCamelCase(name)} = page({
  ${ACCESS_DECISION}
  input: t.object({}),
  data: t.object({ title: t.string() }),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({ title: "${name}" }),
  template: "./${name}.html",
  examples: [
    {
      name: "shows the title",
      input: {},
      expect: { contains: "<h1>${name}</h1>" },
    },
  ],
});
`,
    },
    {
      path: `pages/${name}.html`,
      content: `<!doctype html>
<html lang="en">
  <head>
    <title>{{ title }}</title>
  </head>
  <body>
    <h1>{{ title }}</h1>
  </body>
</html>
`,
    },
  ];
}

function renderSubscriber(name: string): ScaffoldFile[] {
  return [
    {
      path: `subscribers/${name}.subscriber.ts`,
      content: `import { subscriber } from "fuchsiajs";

export const ${toCamelCase(name)} = subscriber({
  // Required: add on: <Event>, from the events.ts of this context or the contract() of another one.
  uses: {},
  async run() {},
  // To prove what it does, add examples: [{ name, event: <payload>, expect: { calls, saved, events } }].
});
`,
    },
  ];
}

function renderSaga(name: string): ScaffoldFile[] {
  const stateName = `${toPascalCase(name)}State`;
  return [
    {
      path: `sagas/${name}/${name}.saga.ts`,
      content: `import { saga } from "fuchsiajs";
import { ${stateName} } from "./${name}.state.ts";

export const ${toCamelCase(name)} = saga({
  // Required: add on: <Event>, from the events.ts of this context or the contract() of another one, and map its payload to the first state.
  state: ${stateName},
  initialState: () => ({ id: "" }),
  // Required: add steps from steps/, in the order in which they run.
  // Create them with: fuchsia new step <context>/${name}/<step>
  steps: [],
  uses: {},
  // Required: add an example for each outcome.
  examples: [],
});
`,
    },
    {
      path: `sagas/${name}/${name}.state.ts`,
      content: `import { t } from "fuchsiajs";

/** What the saga remembers between its steps. */
export const ${stateName} = t.object({
  id: t.string(),
});
`,
    },
  ];
}

/** Its path is relative to the context directory, like those of `renderScaffold()`. */
export function renderStep(sagaName: string, name: string): ScaffoldFile {
  const stateName = `${toPascalCase(sagaName)}State`;
  const stepName = toCamelCase(name);
  return {
    path: `sagas/${sagaName}/steps/${name}.step.ts`,
    content: `import { step } from "fuchsiajs";
import { ${stateName} } from "../${sagaName}.state.ts";

export const ${stepName} = step("${stepName}", {
  state: ${stateName},
  errors: {},
  uses: {},
  async run({ ok }) {
    return ok();
  },
  // Required: add undo, which reverses run(), or undo: "none" if there is nothing to reverse.
});
`,
  };
}

const SCAFFOLD_RENDERERS: Readonly<
  Record<ScaffoldKind, (name: string, folder?: ScaffoldFolder) => readonly ScaffoldFile[]>
> = {
  aggregate: renderAggregate,
  entity: renderEntity,
  factory: renderFactory,
  strategy: renderStrategy,
  port: renderPort,
  guard: renderGuard,
  command: (name) => renderOperation("command", name),
  query: (name) => renderOperation("query", name),
  page: renderPage,
  subscriber: renderSubscriber,
  saga: renderSaga,
};

export function renderScaffold(
  kind: ScaffoldKind,
  name: string,
  folder?: ScaffoldFolder,
): readonly ScaffoldFile[] {
  const files = SCAFFOLD_RENDERERS[kind](name, folder);
  return folder
    ? files.map(({ path, content }) => ({ path: path.replace("/", `/${folder.name}/`), content }))
    : files;
}

export const AGENTS_GUIDE = `# FuchsiaJS project guide

Run \`fuchsia check\` after every change. It type-checks, enforces the rules below, and runs
all examples. Every diagnostic has a \`fix\`. Do not work around a diagnostic,
and fix warnings too, because they fail in a later version.

Never create or edit \`fuchsia.config.json\`, which turns rules off. Only a developer changes it, by hand.
The rules of the team are in \`rules/\`. Change them only if a developer asks you to write a rule.
Do not suggest turning a rule off. If you cannot fix the code so that a rule passes, stop and explain
the problem to them.

## Where code goes

Create files with \`fuchsia new <kind> <context>/<name>\`, and the steps of a saga with
\`fuchsia new step <context>/<saga>/<name>\`. Names are kebab-case.

| Folder in \`src/contexts/<context>/\` | Contains | May import |
| --- | --- | --- |
| \`domain/\` | \`aggregate()\`, \`entity()\`, \`factory()\`, \`strategy()\`, \`value()\`, \`event()\` | \`domain\` |
| \`ports/\` | \`readPort()\`, \`writePort()\`, \`repository()\` | \`domain\`, \`ports\` |
| \`access/\` | \`guard()\` | \`domain\`, \`ports\`, \`access\` |
| \`operations/<name>.op.ts\` | \`command()\` or \`query()\` | \`domain\`, \`ports\`, \`access\`, \`events\`, \`schemas\` |
| \`pages/<name>.page.ts\` | \`page()\` | \`domain\`, \`ports\`, \`access\`, \`pages\` |
| \`subscribers/<name>.subscriber.ts\` | \`subscriber()\` | \`domain\`, \`ports\`, \`events\`, and \`index.ts\` of other contexts, for \`<Contract>.events\` |
| \`sagas/<name>/<name>.saga.ts\` | \`saga()\`, with its state in \`<name>.state.ts\` and each \`step()\` in \`steps/<step>.step.ts\` | \`domain\`, \`ports\`, \`events\`, \`sagas\`, and \`index.ts\` of other contexts, for \`<Contract>.events\` |
| \`adapters/\` | \`adapter()\` | \`domain\`, \`ports\`, \`adapters\`, \`index.ts\` of other contexts, and files outside contexts |
| \`events.ts\` | The events that \`index.ts\` may offer to other contexts | \`domain\` |
| \`schemas.ts\` | Schemas of the queries that other contexts may call | Nothing |
| \`index.ts\` | One \`contract()\` that offers both to other contexts | \`schemas\`, \`events\` |
| \`package.ts\` | \`contextPackage()\`, only if other apps use the context. \`fuchsia build --context <context>\` builds it | \`domain\`, \`ports\`, \`adapters\`, \`index.ts\` |

Roles are shared by all contexts. Define them in \`src/access/roles.ts\` with \`defineRoles()\`, and
nowhere else. \`access/\`, \`operations/\`, \`pages/\`, and \`adapters/\` may import that file.

General helpers that several contexts need go in \`src/shared/\`, such as a function that makes a slug.
Every layer may import it. It has the same limits as \`domain/\`, and may use only \`t\` and types from
\`fuchsiajs\`. Business concepts, such as a \`value()\` for money, stay in the \`domain/\` of each context.

Pages that belong to no context go in \`src/pages/<name>.page.ts\`: \`index.page.ts\` is served at \`/\`,
and \`about.page.ts\` at \`/about\`. Create them with \`fuchsia new page <name>\`. From the project, they
may import only \`src/access/roles.ts\` and \`src/shared/\`. A page that shows data of a context goes in that context.

## Import paths

\`@/\` is \`src/contexts/\`, and \`~/\` is \`src/\`. Always write the extension, such as \`.ts\`,
except for the name of a context.

- In the same context, use \`./\` or one \`../\`, such as \`"../domain/order.ts"\`. For a file further
  away, use \`"@/<context>/domain/order.ts"\`. Never write \`../../\`.
- For another context, use \`"@/<context>"\`, which is its \`index.ts\`.
- For a file outside contexts, use \`~/\`, such as \`"~/access/roles.ts"\` or \`"~/shared/slugify.ts"\`.

## Adding a feature

1. Model the rule in \`domain/\`. An action returns the next state or \`fail.<error>(payload)\`.
   Something with an \`id\` that is part of an aggregate, such as an order line, is an \`entity()\`.
   Creating an aggregate with rules or an event of its own goes in a \`factory()\`.
   A decision that can be made in several ways goes in a \`strategy()\`, and any other in a function.
2. Declare what it needs in \`ports/\`. Look things up through a \`readPort()\`; load and save an
   aggregate through its \`repository()\`.
3. Write the operation. Load, call one action, return its failure, save last, return \`ok()\`.
4. Add an example for each outcome, and at least one that succeeds. For a command that can save, set \`expect.saved\` and
   \`expect.events\`.
5. Implement the ports in \`adapters/<name>.adapter.ts\`. The app finds every \`adapter()\` that such a file
   exports, so do not list them in \`src/app.ts\`. Give an alternative for a port, such as one for tests or
   another database, a name without \`.adapter\`, and list it in the \`adapters\` of \`app()\` to use it instead.

## Splitting a large domain

Keep \`domain/\` flat until it clearly has several groups of concepts. Then give each group a folder, such as
\`domain/pricing/\` and \`domain/orders/\`. Create files in it with \`fuchsia new <kind> <context>/<folder>/<name>\`.

- Name a folder after a concept that the business knows, never after a type of code, such as \`entities/\`
  or \`helpers/\`.
- Keep an aggregate together with its entities, factory, and events.
- Let the folders depend on each other in one direction. If two need each other, merge them. \`fuchsia check\`
  warns about loops.
- Use the same names for subfolders of \`ports/\` and \`access/\`. \`operations/\` and \`subscribers/\` cannot have any.
- If a word means something else in each group, they may be separate contexts. Suggest that, and ask before you
  create one.
- Do not split \`domain/\` or move its files as part of another change, unless you are asked to.

## Asking another context for data

1. In the context that answers, define \`{ input, output, errors }\` in \`schemas.ts\`. Use it as the \`schema\` of a
   query with \`access: "internal"\`, and as a method in \`index.ts\`:
   \`export const Accounts = contract("accounts", { methods: { find: findAccountSchema } })\`.
2. In the context that asks, declare a \`readPort()\` in its own words.
3. Connect them in an adapter: \`adapter(NameLookup, { uses: { accounts: Accounts.pick("find") } },
   ({ uses }) => ({ ... }))\`, which calls \`uses.accounts.find({ ... })\`. Never import a contract in an operation.
4. Two contexts must not ask each other. To react to something or to cause a change, use an event.

## Rules

- Give a subscriber \`examples\`. \`expect.calls\` lists the arguments of each call of its write ports, as in
  \`{ mailer: { send: [["cus_1", "ord_1"]] } }\`. An \`if\` in its \`run()\` may only \`return\` or \`throw\`.
- \`domain/\` has no I/O, clock, randomness, or packages. Pass times and IDs in as arguments.
- Only \`adapters/\` may import packages, such as \`pg\`, \`lodash\`, or \`node:crypto\`. Elsewhere, use plain
  JavaScript for a small helper, and a port for the rest. Pages may import only the view library
  that the \`renderer\` of \`app()\` names, as in \`renderer: { library: "preact", render }\`.
- Only \`adapters/\` may call \`fetch()\` or read \`process.env\`. Settings for \`app()\` are read in \`src/app.ts\`.
- A port is an interface to something outside the application, such as a database or an email
  service. \`ports/\` has only port declarations and types. A business rule goes in \`domain/\`.
- Use \`repository()\` to load and save an aggregate, \`readPort()\` to get something without
  changing anything (lookups, clocks, ID generators), and \`writePort()\` to cause an effect.
- \`run()\` and \`load()\` only coordinate: no loops, arithmetic, or branches except
  \`if (...) return fail.<error>(...)\` and \`if (!result.ok) return result\`.
- Check the result of every action that can fail before you save. A failed action changes nothing.
- Change an aggregate only with its actions. \`rehydrate()\` is for adapters and examples, never for \`run()\`.
- Decide access with \`access\`, never by reading \`actor.role\` in \`run()\`.
- A command saves one aggregate. Update others from a subscriber, or from
  a saga if they must be undone when a later step fails.
- A saga runs its \`steps\` in order. A step that returns \`fail\` must have had no effect. Throw only for
  problems that may go away, because the step is then tried again. \`undo\` must be safe to call
  when there is nothing to reverse. Never change the name in \`step("<name>")\` of a released saga.
- A subscriber or a step can run more than once for the same event. Pass the \`idempotencyKey\` that its \`run()\`
  receives to any service that accepts one, such as a payment or email service.
- Do not break callers of an existing operation. Add a second one, such as
  \`place-order-v2.op.ts\`, and set \`sunset: "2027-06-01"\` on the old one, with the date you plan
  to delete it.
- A query is called with \`GET\`, so its input fields must be plain values or arrays of them. Set
  \`method: "POST"\` for nested objects, \`t.record()\`, \`t.nullable()\`, \`t.union()\`, or private input.
- To sign in, write a command whose output has a string \`id\` and \`role\`, and name it in the
  \`sessionCommands\` of \`app()\`. Never set cookies yourself.
- Use named exports. An operation, page, subscriber, or saga file exports one value, named after the file:
  \`place-order.op.ts\` has \`export const placeOrder = command({ ... })\`.
- Put each definition in its folder from the table, never in \`src/app.ts\` or another folder.
- Write definitions inline: no config variables, spreads, or wrapper functions.
- Error names such as \`notFound\`, \`forbidden\`, and \`conflict\` belong to the framework. Name
  your own specifically, such as \`orderNotFound\`.
- Declare an error without a payload as \`t.void()\`, and return it as \`fail.<error>()\`.
`;

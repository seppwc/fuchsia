import { createFail, describeIssues } from "../../domain/results/failures";
import { err, ok } from "../../domain/results/result";
import { outcomeOf, runActivity, type ActivityHooks } from "../activity";
import { createCallContext, type CallContext } from "../call-context";
import type { OperationDefinition } from "../operations/operation";
import type { OperationSchema } from "../operations/operation-schema";
import { toOutcome, type OperationOutcome } from "../outcome";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { AdapterContext, PortAdapter, PortKind } from "../ports/ports";
import type { ContractDefinition } from "./contract";

type AnyAdapter = PortAdapter<unknown, PortKind>;

/** What `loadContexts()` returns. Both records have keys in camelCase. */
export interface ContractContexts {
  readonly operations: Readonly<Record<string, OperationDefinition>>;
  readonly contracts: Readonly<Record<string, ContractDefinition>>;
}

/** A query of a contract, under the name that other contexts know. */
interface PublishedQuery {
  /** `<context>.<method>` */
  readonly method: string;
  /** `<context>.<query>` */
  readonly name: string;
  readonly query: OperationDefinition;
}

type PublishedQueries = ReadonlyMap<OperationSchema, PublishedQuery>;

function findPublishedQuery(
  method: string,
  context: string,
  schema: OperationSchema,
  operations: ContractContexts["operations"],
): PublishedQuery {
  const answers = Object.entries(operations).filter(
    ([name, operation]) => operation.schema === schema && name.startsWith(`${context}.`),
  );
  const [answer] = answers;
  if (!answer) {
    throw new Error(
      `Contract method "${method}" has no query in its context with that schema. Pass the same object to both, not a copy.`,
    );
  }
  if (answers.length > 1) {
    const names = answers.map(([name]) => `"${name}"`).join(" and ");
    throw new Error(`Contract method "${method}" needs one query with its schema, but found ${names}.`);
  }
  const [name, query] = answer;
  if (query.kind !== "query") {
    throw new Error(
      `Contract method "${method}" cannot be the command "${name}". Publish an event, and react to it in a subscriber or saga.`,
    );
  }
  if (query.access !== "internal" && query.access !== "public") {
    throw new Error(
      `Query "${name}" answers contract method "${method}", so its access must be "internal" or "public". Calls between contexts have no actor.`,
    );
  }
  return { method, name, query };
}

function assertHasContract(
  { name, access, schema }: OperationDefinition & { readonly name: string },
  published: PublishedQueries,
): void {
  if (access === "internal" && !published.has(schema)) {
    throw new Error(`Query "${name}" has access: "internal", but no contract offers its schema.`);
  }
}

function publishQueries({ operations, contracts }: ContractContexts): PublishedQueries {
  const published = new Map<OperationSchema, PublishedQuery>();
  for (const [context, { methods }] of Object.entries(contracts)) {
    for (const [methodName, schema] of Object.entries(methods)) {
      const method = `${context}.${methodName}`;
      const other = published.get(schema);
      if (other) {
        throw new Error(`Contract methods "${other.method}" and "${method}" have the same schema.`);
      }
      published.set(schema, findPublishedQuery(method, context, schema, operations));
    }
  }
  for (const [name, operation] of Object.entries(operations)) {
    assertHasContract({ ...operation, name }, published);
  }
  return published;
}

function findUsedQueries({ port, uses = {} }: AnyAdapter, published: PublishedQueries): PublishedQuery[] {
  return Object.values(uses).flatMap(({ contract: contractName, methods }) =>
    Object.entries(methods).map(([methodName, schema]) => {
      const query = published.get(schema);
      if (!query) {
        throw new Error(
          `The adapter for port "${port.name}" calls "${contractName}.${methodName}", but the app has no such contract method.`,
        );
      }
      return query;
    }),
  );
}

/** A query that reaches itself through adapters would never finish. */
function assertNoLoops(adapters: readonly AnyAdapter[], published: PublishedQueries): void {
  const adaptersByPort = new Map(adapters.map((entry) => [entry.port.token, entry]));
  const finished = new Set<string>();

  const visit = ({ name, query }: PublishedQuery, path: readonly string[]): void => {
    if (path.includes(name)) {
      const loop = [...path.slice(path.indexOf(name)), name].join(" → ");
      throw new Error(`Contexts call each other in a loop: ${loop}.`);
    }
    if (finished.has(name)) {
      return;
    }
    for (const { token } of Object.values(query.uses)) {
      const portAdapter = adaptersByPort.get(token);
      for (const next of portAdapter ? findUsedQueries(portAdapter, published) : []) {
        visit(next, [...path, name]);
      }
    }
    finished.add(name);
  };
  for (const query of published.values()) {
    visit(query, []);
  }
}

/** Runs the queries that contracts offer, outside the transaction of the caller. */
class ContractCaller {
  constructor(
    private readonly adapters: AdapterRegistry,
    private readonly activityHooks: ActivityHooks,
    private readonly reportError: (error: unknown) => void,
  ) {}

  /** What the query throws reaches the caller, which fails too. */
  async call(
    { method, name, query }: PublishedQuery,
    input: unknown,
    context: CallContext,
  ): Promise<unknown> {
    const { schema } = query;
    const parsedInput = schema.input.parse(input);
    if (!parsedInput.ok) {
      throw new Error(`Invalid input for "${method}": ${describeIssues(parsedInput.issues)}`);
    }
    const outcome = await runActivity(
      this.activityHooks,
      this.reportError,
      { kind: "operation", name, requestId: context.requestId },
      async () => this.run(query, parsedInput.value, context),
      outcomeOf,
    );
    if (Object.keys(schema.errors).length === 0) {
      return outcome.ok ? outcome.data : undefined;
    }
    return outcome.ok ? ok(outcome.data) : err(outcome.error, outcome.data);
  }

  private async run(
    { schema, uses, run }: OperationDefinition,
    input: unknown,
    context: CallContext,
  ): Promise<OperationOutcome> {
    const result: unknown = await run({
      input,
      actor: null,
      resource: undefined,
      uses: this.adapters.bindUses(uses, createCallContext(context)),
      ok,
      fail: createFail(schema.errors),
    });
    return toOutcome(schema, result);
  }
}

/**
 * Connects adapters that call the contracts of other contexts to the queries that answer.
 * `serve()` and `createRequestHandler()` do this. Call it for an `OperationExecutor` or an
 * `OutboxRelay` that you create, with what `loadContexts()` returned.
 */
export function connectContracts(
  adapters: readonly AnyAdapter[],
  contexts: ContractContexts,
  {
    reportError = () => undefined,
    ...activityHooks
  }: ActivityHooks & { readonly reportError?: (error: unknown) => void } = {},
): AnyAdapter[] {
  const published = publishQueries(contexts);
  assertNoLoops(adapters, published);

  const connectedAdapters = adapters.map((source): AnyAdapter => {
    if (!source.uses) {
      return source;
    }
    findUsedQueries(source, published);
    const implement = (context: AdapterContext): unknown =>
      source.implement({ ...context, uses: bindContracts(source.uses!, context) } as AdapterContext);
    return Object.freeze({ kind: "adapter", port: source.port, implementation: implement, implement });
  });

  const caller = new ContractCaller(
    new AdapterRegistry(connectedAdapters),
    activityHooks,
    reportError,
  );
  function bindContracts(uses: NonNullable<AnyAdapter["uses"]>, context: CallContext) {
    return Object.fromEntries(
      Object.entries(uses).map(([key, { methods }]) => [
        key,
        Object.fromEntries(
          Object.entries(methods).map(([methodName, schema]) => [
            methodName,
            (input: unknown) => caller.call(published.get(schema)!, input, context),
          ]),
        ),
      ]),
    );
  }
  return connectedAdapters;
}

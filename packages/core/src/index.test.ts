import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  AggregateValidationError,
  CONTEXT_FOLDERS,
  ContextLayout,
  EventValidationError,
  OperationExecutor,
  VERSION,
  ValueValidationError,
  adapter,
  aggregate,
  command,
  defineRoles,
  event,
  writePort,
  query,
  readPort,
  runExamples,
  t,
  value,
  type Actor,
  type CommandDefinition,
  type ContextFolder,
  type ContextLayer,
  type EntryPointCall,
  type Id,
  type Infer,
  type OperationAccess,
  type OperationOutcome,
  type Port,
  type PortAdapter,
  type QueryDefinition,
  type ReadPort,
  type Result,
  type RoleSet,
  type RolesDefinition,
  type RunExamplesResult,
  type Schema,
  type SchemaDocument,
  type TypeIr,
  type ValidationIssue,
  type ValidationResult,
  type WritePort,
} from "./index";

describe("fuchsiajs", () => {
  it("exports the version from package.json", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, "../package.json"), "utf8"),
    ) as { version: string };

    expect(VERSION).toBe(manifest.version);
  });

  it("exports Phase 1 schema, domain primitives, types, and validation errors", () => {
    const Email = value("Email", t.object({ address: t.string() }));
    const Created = event("Created", t.object({ address: t.string() }));
    const Item = aggregate("Item", {
      state: t.object({ id: t.string(), email: Email }),
      errors: {},
      actions: {},
    });

    const email = Email.create({ address: "ada@example.com" });
    const created = Created.create({ address: "ada@example.com" });
    const item = Item.create({ id: "item_1", email });

    expect(email.address).toBe("ada@example.com");
    expect(created.type).toBe("Created");
    expect(item.version).toBe(0);
    expect(ValueValidationError).toBeTypeOf("function");
    expect(EventValidationError).toBeTypeOf("function");
    expect(AggregateValidationError).toBeTypeOf("function");
    expectTypeOf<Id<"Item">>().not.toBeNever();
    expectTypeOf<Infer<typeof Email>>().not.toBeNever();
    expectTypeOf<Schema<string>>().not.toBeNever();
    expectTypeOf<ValidationIssue>().not.toBeNever();
    expectTypeOf<ValidationResult<string>>().not.toBeNever();
    expectTypeOf<TypeIr>().not.toBeNever();
    expectTypeOf<SchemaDocument>().not.toBeNever();
    expectTypeOf<Result<number, "Fail", undefined>>().not.toBeNever();
  });

  it("exports Phase 2 operation, port, layout, executor, and runExamples APIs", async () => {
    const roles = defineRoles("customer", "staff");
    const Views = readPort<{ ping(): Promise<string> }>("views");
    const Store = writePort<{ save(id: string): Promise<void> }>("store");
    const viewsAdapter = adapter(Views, { async ping() { return "pong"; } });
    const ping = query({
      access: roles.any("customer"),
      input: t.object({}),
      output: t.object({ reply: t.string() }),
      errors: {},
      uses: { views: Views },
      async run({ uses, ok }) {
        return ok({ reply: await uses.views.ping() });
      },
      examples: [
        {
          name: "pings",
          input: {},
          actor: { id: "c1", role: "customer" },
          given: { views: { ping: "pong" } },
          expect: { output: { reply: "pong" } },
        },
      ],
    });
    const noop = command({
      access: "public",
      input: t.object({ id: t.string() }),
      output: t.object({ ok: t.boolean() }),
      errors: {},
      uses: { store: Store },
      async run({ input, uses, ok }) {
        await uses.store.save(input.id);
        return ok({ ok: true });
      },
      examples: [
        {
          name: "saves",
          input: { id: "1" },
          actor: null,
          given: { store: { save: undefined } },
          expect: { output: { ok: true } },
        },
      ],
    });

    const executor = new OperationExecutor({
      operations: { "health.ping": ping },
      adapters: [viewsAdapter],
    });
    const outcome = await executor.execute({
      name: "health.ping",
      input: {},
      actor: { id: "c1", role: "customer" },
    });
    const examplesResult = await runExamples({
      "health.ping": ping,
      "health.noop": noop,
    });

    expect(outcome).toEqual({ ok: true, data: { reply: "pong" } });
    expect(examplesResult.ok).toBe(true);
    expect(ContextLayout.operationRpcName("src/contexts/health/operations/ping.op.ts")).toBe(
      "health.ping",
    );
    expect(CONTEXT_FOLDERS).toContain("operations");
    expectTypeOf<Actor>().not.toBeNever();
    expectTypeOf<CommandDefinition>().not.toBeNever();
    expectTypeOf<QueryDefinition>().not.toBeNever();
    expectTypeOf<ContextFolder>().not.toBeNever();
    expectTypeOf<ContextLayer>().not.toBeNever();
    expectTypeOf<OperationAccess>().not.toBeNever();
    expectTypeOf<Port<{ ping(): void }>>().not.toBeNever();
    expectTypeOf<ReadPort<{ ping(): void }>>().not.toBeNever();
    expectTypeOf<WritePort<{ save(): void }>>().not.toBeNever();
    expectTypeOf<PortAdapter>().not.toBeNever();
    expectTypeOf<RoleSet>().not.toBeNever();
    expectTypeOf<RolesDefinition>().not.toBeNever();
    expectTypeOf<EntryPointCall>().not.toBeNever();
    expectTypeOf<OperationOutcome>().not.toBeNever();
    expectTypeOf<RunExamplesResult>().not.toBeNever();
  });
});

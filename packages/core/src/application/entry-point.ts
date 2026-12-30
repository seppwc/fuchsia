import { createFail, type ErrorSchemas, type Fail } from "../domain/results/failures";
import { ok } from "../domain/results/result";
import type { Schema } from "../schema/t";
import { guardDeny, isGuard, isGuardDeny } from "./access/guard";
import { createCallContext, type CallContext } from "./call-context";
import { evaluateOperationAccess, type OperationAccess } from "./access/access";
import { builtinFailure, type Failure } from "./outcome";
import type { AdapterRegistry } from "./ports/adapter-registry";
import type { PortUses } from "./ports/ports";
import type { Actor } from "./access/roles";

/**
 * A request for an operation or a page. Without a `requestId`, it gets a new one, which
 * `authenticate` and `onError` receive.
 */
export interface EntryPointCall extends Partial<CallContext> {
  /** `<context>.<name>`, in camelCase. */
  readonly name: string;
  readonly input: unknown;
  readonly actor?: Actor | null;
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>;
  /** Makes a command that already succeeded return the same result again. Queries ignore it. */
  readonly idempotencyKey?: string;
}

/** A call with everything that adapters need to know about it. */
export type IdentifiedCall = EntryPointCall & CallContext;

export function identifyCall(call: EntryPointCall): IdentifiedCall {
  return { ...call, ...createCallContext(call) };
}

/** Resolves who is calling. It runs before the input is validated. */
export type Authenticate = (
  call: EntryPointCall,
) => Promise<Actor | null> | Actor | null;

/** What operations and pages have in common. */
interface EntryPointDefinition {
  readonly access: OperationAccess;
  readonly uses: PortUses;
}

interface CallSchema {
  readonly input: Schema<unknown>;
  readonly errors: Readonly<ErrorSchemas>;
}

interface HandlerContext {
  readonly input: unknown;
  readonly actor: Actor | null;
  readonly resource: unknown;
  readonly ok: typeof ok;
  readonly fail: Fail<ErrorSchemas>;
}

export type Admission<TDefinition> =
  | {
      readonly admitted: true;
      readonly definition: TDefinition;
      readonly context: HandlerContext;
    }
  | { readonly admitted: false; readonly failure: Failure };

function reject(failure: Failure): {
  readonly admitted: false;
  readonly failure: Failure;
} {
  return { admitted: false, failure };
}

/** Looks up, authorizes, and validates a call before its handler runs. */
export class EntryPointGate<TDefinition extends EntryPointDefinition> {
  private readonly definitions: ReadonlyMap<string, TDefinition>;
  private readonly schemaOf: (definition: TDefinition) => CallSchema;
  private readonly adapters: AdapterRegistry;
  private readonly authenticate?: Authenticate;

  constructor(options: {
    readonly label: "Operation" | "Page";
    readonly definitions: Readonly<Record<string, TDefinition>>;
    readonly schemaOf: (definition: TDefinition) => CallSchema;
    readonly adapters: AdapterRegistry;
    readonly authenticate?: Authenticate;
  }) {
    const { label, definitions, adapters } = options;
    this.schemaOf = options.schemaOf;
    this.definitions = new Map(Object.entries(definitions));
    this.adapters = adapters;
    for (const [name, { access, uses }] of this.definitions) {
      adapters.assertUses(`${label} "${name}"`, uses);
      if (isGuard(access)) {
        adapters.assertUses(`Guard on ${label.toLowerCase()} "${name}"`, access.uses);
      }
    }
    this.authenticate = options.authenticate;
  }

  async admit(call: IdentifiedCall): Promise<Admission<TDefinition>> {
    const definition = this.definitions.get(call.name);
    // Only connectContracts() calls internal queries, without this gate.
    if (!definition || definition.access === "internal") {
      return reject(builtinFailure("notFound"));
    }

    const actor = this.authenticate
      ? await this.authenticate(call)
      : (call.actor ?? null);
    const roleCheck = evaluateOperationAccess(definition.access, actor);
    if (!roleCheck.allowed) {
      return reject(builtinFailure(roleCheck.reason));
    }

    const schema = this.schemaOf(definition);
    const parsedInput = schema.input.parse(call.input);
    if (!parsedInput.ok) {
      return reject(
        builtinFailure("invalidInput", { issues: parsedInput.issues }),
      );
    }
    const context = {
      input: parsedInput.value,
      actor,
      resource: undefined,
      ok,
      fail: createFail(schema.errors),
    };
    if (!isGuard(definition.access)) {
      return { admitted: true, definition, context };
    }

    const guardInput = definition.access.input.parse(parsedInput.value);
    if (!guardInput.ok) {
      return reject(
        builtinFailure("invalidInput", { issues: guardInput.issues }),
      );
    }
    const resource = await definition.access.check({
      actor: actor as Actor,
      input: guardInput.value,
      uses: this.adapters.bindUses(definition.access.uses, createCallContext(call)),
      deny: guardDeny,
    });
    return isGuardDeny(resource)
      ? reject(builtinFailure(resource.reason))
      : { admitted: true, definition, context: { ...context, resource } };
  }
}

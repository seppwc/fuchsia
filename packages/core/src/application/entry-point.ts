import { createFail, type ErrorSchemas, type Fail } from "../domain/results/failures";
import { ok } from "../domain/results/result";
import type { Schema } from "../schema/t";
import { guardDeny, isGuard, isGuardDeny } from "./access/guard";
import { evaluateOperationAccess, type OperationAccess } from "./access/access";
import { builtinFailure, type Failure } from "./outcome";
import type { AdapterRegistry } from "./ports/adapter-registry";
import type { PortUses } from "./ports/ports";
import type { Actor } from "./access/roles";

/** A request for an operation or a page. */
export interface EntryPointCall {
  /** `<context>.<name>`, in camelCase. */
  readonly name: string;
  readonly input: unknown;
  readonly actor?: Actor | null;
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>;
  /** Makes a command that already succeeded return the same result again. Queries ignore it. */
  readonly idempotencyKey?: string;
}

/** Resolves who is calling. It runs before the input is validated. */
export type Authenticate = (
  call: EntryPointCall,
) => Promise<Actor | null> | Actor | null;

/** What operations and pages have in common. */
interface EntryPointDefinition {
  readonly access: OperationAccess;
  readonly input: Schema<unknown>;
  readonly errors: Readonly<ErrorSchemas>;
  readonly uses: PortUses;
}

interface HandlerContext {
  readonly input: unknown;
  readonly actor: Actor | null;
  readonly resource: unknown;
  readonly uses: Record<string, unknown>;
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

interface BoundEntryPoint<TDefinition> {
  readonly definition: TDefinition;
  readonly uses: Record<string, unknown>;
  readonly guardUses: Record<string, unknown>;
}

function reject(failure: Failure): {
  readonly admitted: false;
  readonly failure: Failure;
} {
  return { admitted: false, failure };
}

/** Looks up, authorizes, and validates a call before its handler runs. */
export class EntryPointGate<TDefinition extends EntryPointDefinition> {
  private readonly entryPoints: ReadonlyMap<
    string,
    BoundEntryPoint<TDefinition>
  >;
  private readonly authenticate?: Authenticate;

  constructor(options: {
    readonly label: "Operation" | "Page";
    readonly definitions: Readonly<Record<string, TDefinition>>;
    readonly adapters: AdapterRegistry;
    readonly authenticate?: Authenticate;
  }) {
    const { label, definitions, adapters } = options;
    this.entryPoints = new Map(
      Object.entries(definitions).map(([name, definition]) => [
        name,
        {
          definition,
          uses: adapters.bindUses(`${label} "${name}"`, definition.uses),
          guardUses: isGuard(definition.access)
            ? adapters.bindUses(
                `Guard on ${label.toLowerCase()} "${name}"`,
                definition.access.uses,
              )
            : {},
        },
      ]),
    );
    this.authenticate = options.authenticate;
  }

  async admit(call: EntryPointCall): Promise<Admission<TDefinition>> {
    const entryPoint = this.entryPoints.get(call.name);
    if (!entryPoint) {
      return reject(builtinFailure("notFound"));
    }
    const { definition, uses, guardUses } = entryPoint;

    const actor = this.authenticate
      ? await this.authenticate(call)
      : (call.actor ?? null);
    const roleCheck = evaluateOperationAccess(definition.access, actor);
    if (!roleCheck.allowed) {
      return reject(builtinFailure(roleCheck.reason));
    }

    const parsedInput = definition.input.parse(call.input);
    if (!parsedInput.ok) {
      return reject(
        builtinFailure("invalidInput", { issues: parsedInput.issues }),
      );
    }
    const context = {
      input: parsedInput.value,
      actor,
      resource: undefined,
      uses,
      ok,
      fail: createFail(definition.errors),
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
      uses: guardUses,
      deny: guardDeny,
    });
    return isGuardDeny(resource)
      ? reject(builtinFailure(resource.reason))
      : { admitted: true, definition, context: { ...context, resource } };
  }
}

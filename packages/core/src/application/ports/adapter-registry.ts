import type { CallContext } from "../call-context";
import type {
  AdapterContext,
  Port,
  PortAdapter,
  PortKind,
  PortUses,
} from "./ports";

export function bindPort<TMethods, TKind extends PortKind>(
  targetPort: Port<TMethods, TKind>,
  implementation: TMethods,
): TMethods {
  if (typeof implementation !== "object" || implementation === null) {
    throw new Error(`Cannot bind port "${targetPort.name}" to a non-object implementation.`);
  }

  const implRecord = implementation as Record<string, unknown>;
  const allowedMethods = targetPort.allowedMethods;

  if (allowedMethods) {
    for (const method of allowedMethods) {
      if (typeof implRecord[method] !== "function") {
        throw new Error(
          `Implementation for port "${targetPort.name}" is missing method "${method}".`,
        );
      }
    }
  }

  const allowedSet = allowedMethods ? new Set<string>(allowedMethods) : undefined;

  return new Proxy(implRecord, {
    get(target, prop) {
      if (typeof prop !== "string") {
        return undefined;
      }
      if (allowedSet && !allowedSet.has(prop)) {
        return undefined;
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    has(target, prop) {
      if (typeof prop !== "string") {
        return false;
      }
      if (allowedSet && !allowedSet.has(prop)) {
        return false;
      }
      return prop in target;
    },
    ownKeys(target) {
      if (allowedMethods) {
        return allowedMethods.filter((method) => method in target);
      }
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop !== "string") {
        return undefined;
      }
      if (allowedSet && !allowedSet.has(prop)) {
        return undefined;
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  }) as unknown as TMethods;
}

export function assertOneAdapterPerPort(
  adapters: readonly PortAdapter<unknown, PortKind>[],
): void {
  const seenPorts = new Set<symbol>();
  for (const { port: targetPort } of adapters) {
    if (seenPorts.has(targetPort.token)) {
      throw new Error(`Port "${targetPort.name}" has more than one adapter.`);
    }
    seenPorts.add(targetPort.token);
  }
}

export class AdapterRegistry {
  private readonly adaptersByToken: ReadonlyMap<symbol, PortAdapter<unknown, PortKind>>;

  constructor(adapters: readonly PortAdapter<unknown, PortKind>[] = []) {
    assertOneAdapterPerPort(adapters);
    const unconnected = adapters.find(({ uses }) => uses !== undefined);
    if (unconnected) {
      throw new Error(
        `The adapter for port "${unconnected.port.name}" calls another context. Pass the adapters through connectContracts() first.`,
      );
    }
    this.adaptersByToken = new Map(adapters.map((entry) => [entry.port.token, entry]));
  }

  /** Finds missing adapters at startup. What a function returns is only known in a call. */
  assertUses(ownerLabel: string, uses: PortUses): void {
    for (const [key, targetPort] of Object.entries(uses)) {
      const portAdapter = this.adaptersByToken.get(targetPort.token);
      if (!portAdapter) {
        throw new Error(
          `${ownerLabel} requires an adapter for port "${targetPort.name}" (uses.${key}).`,
        );
      }
      if (typeof portAdapter.implementation !== "function") {
        bindPort(targetPort, portAdapter.implementation);
      }
    }
  }

  /** Returns the implementation of each port for one call. */
  implementUses(uses: PortUses, context: AdapterContext): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(uses).map(([key, targetPort]) => [
        key,
        this.adaptersByToken.get(targetPort.token)?.implement(context),
      ]),
    );
  }

  /** Binds ports for a call without a transaction. */
  bindUses(uses: PortUses, context: CallContext): Record<string, unknown> {
    const implementations = this.implementUses(uses, { ...context, tx: undefined });
    return Object.fromEntries(
      Object.entries(uses).map(([key, targetPort]) => [
        key,
        bindPort(targetPort, implementations[key]),
      ]),
    );
  }
}

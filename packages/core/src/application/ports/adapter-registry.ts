import type { Port, PortAdapter, PortKind, PortUses } from "./ports";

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
  private readonly implementationsByToken = new Map<symbol, unknown>();

  constructor(adapters: readonly PortAdapter<unknown, PortKind>[] = []) {
    assertOneAdapterPerPort(adapters);
    for (const { port: targetPort, implementation } of adapters) {
      this.implementationsByToken.set(targetPort.token, implementation);
    }
  }

  implementationOf(targetPort: Port<unknown, PortKind>): unknown {
    return this.implementationsByToken.get(targetPort.token);
  }

  bindUses(ownerLabel: string, uses: PortUses): Record<string, unknown> {
    const boundUses: Record<string, unknown> = {};
    for (const [key, targetPort] of Object.entries(uses)) {
      if (!this.implementationsByToken.has(targetPort.token)) {
        throw new Error(
          `${ownerLabel} requires an adapter for port "${targetPort.name}" (uses.${key}).`,
        );
      }
      boundUses[key] = bindPort(targetPort, this.implementationOf(targetPort));
    }
    return boundUses;
  }
}

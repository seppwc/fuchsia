declare const PORT_KIND: unique symbol;
declare const PORT_METHODS: unique symbol;

export type PortKind = "read" | "write";

export type PortMethod = (...args: never[]) => unknown;

export type PortMethodsConstraint<T> = {
  [K in keyof T]: PortMethod;
};

export interface Port<TMethods, TKind extends PortKind = PortKind> {
  readonly [PORT_KIND]?: TKind;
  readonly [PORT_METHODS]?: TMethods;
  readonly token: symbol;
  readonly name: string;
  readonly kind: TKind;
  readonly allowedMethods?: readonly string[];
  pick<const K extends keyof TMethods & string>(...methods: K[]): Port<Pick<TMethods, K>, TKind>;
}

export type WritePort<TMethods> = Port<TMethods, "write">;
export type ReadPort<TMethods> = Port<TMethods, "read">;

export type InferPortMethods<P> = P extends Port<infer TMethods, PortKind> ? TMethods : never;
export type InferPortKind<P> = P extends Port<unknown, infer TKind> ? TKind : never;

export interface PortAdapter<TMethods = unknown, TKind extends PortKind = PortKind> {
  readonly kind: "adapter";
  readonly port: Port<TMethods, TKind>;
  readonly implementation: TMethods;
}

export function isPort(value: unknown): value is Port<unknown, PortKind> {
  return (
    typeof value === "object" &&
    value !== null &&
    "token" in value &&
    typeof (value as { token: unknown }).token === "symbol" &&
    "kind" in value &&
    ((value as { kind: unknown }).kind === "read" ||
      (value as { kind: unknown }).kind === "write")
  );
}

function createPortInstance<TMethods, TKind extends PortKind>(
  name: string,
  kind: TKind,
  token: symbol,
  allowedMethods?: readonly (keyof TMethods & string)[],
): Port<TMethods, TKind> {
  const allowedSet = allowedMethods ? new Set<string>(allowedMethods) : undefined;

  const instance: Port<TMethods, TKind> = {
    token,
    name,
    kind,
    ...(allowedMethods ? { allowedMethods: Object.freeze([...allowedMethods]) } : {}),
    pick<const K extends keyof TMethods & string>(
      ...methods: K[]
    ): Port<Pick<TMethods, K>, TKind> {
      if (methods.length === 0) {
        throw new Error(`Port "${name}".pick() requires at least one method name.`);
      }
      if (allowedSet) {
        for (const method of methods) {
          if (!allowedSet.has(method)) {
            throw new Error(
              `Method "${method}" is not available on narrowed port "${name}".`,
            );
          }
        }
      }
      const uniqueMethods = Array.from(new Set(methods)) as K[];
      return createPortInstance<Pick<TMethods, K>, TKind>(name, kind, token, uniqueMethods);
    },
  };

  return Object.freeze(instance);
}

function assertValidPortName(name: string): string {
  if (name.trim().length === 0) {
    throw new Error("Port name must be a non-empty string.");
  }
  return name;
}

export function port<TMethods extends PortMethodsConstraint<TMethods>>(
  name: string,
): WritePort<TMethods> {
  const validName = assertValidPortName(name);
  return createPortInstance<TMethods, "write">(validName, "write", Symbol(`port:${validName}`));
}

export function readPort<TMethods extends PortMethodsConstraint<TMethods>>(
  name: string,
): ReadPort<TMethods> {
  const validName = assertValidPortName(name);
  return createPortInstance<TMethods, "read">(validName, "read", Symbol(`readPort:${validName}`));
}

export function adapter<TMethods, TKind extends PortKind>(
  targetPort: Port<TMethods, TKind>,
  implementation: TMethods,
): PortAdapter<TMethods, TKind> {
  if (typeof implementation !== "object" || implementation === null) {
    throw new Error(`Adapter for port "${targetPort.name}" requires an implementation object.`);
  }

  return Object.freeze({
    kind: "adapter",
    port: targetPort,
    implementation,
  });
}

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

export function bindUsesRecord(
  ownerLabel: string,
  usesRecord: Readonly<Record<string, Port<unknown, PortKind>>>,
  adaptersByToken: ReadonlyMap<symbol, unknown>,
): Record<string, unknown> {
  const uses: Record<string, unknown> = {};
  for (const [key, portDef] of Object.entries(usesRecord)) {
    if (!adaptersByToken.has(portDef.token)) {
      throw new Error(
        `${ownerLabel} requires an adapter for port "${portDef.name}" (uses.${key}).`,
      );
    }
    const impl = adaptersByToken.get(portDef.token);
    uses[key] = bindPort(portDef, impl);
  }
  return uses;
}

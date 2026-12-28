import type { CallContext } from "../call-context";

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
  readonly implementation: AdapterImplementation<TMethods>;
  /** Returns the methods for one call, such as for an adapter that wraps this one. */
  implement(context: AdapterContext): TMethods;
}

/** What an adapter knows about the call that it works for. */
export interface AdapterContext extends CallContext {
  /**
   * What the `transaction` of the app passes on. `undefined` where there is no
   * transaction: in queries, guards, and pages.
   */
  readonly tx: unknown;
}

/** The methods of a port, or a function that creates them for each call. */
export type AdapterImplementation<TMethods> = TMethods | ((context: AdapterContext) => TMethods);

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

/** Declares an interface to something outside that has an effect there, such as a mailer. For commands and subscribers. */
export function writePort<TMethods extends PortMethodsConstraint<TMethods>>(
  name: string,
): WritePort<TMethods> {
  const validName = assertValidPortName(name);
  return createPortInstance<TMethods, "write">(validName, "write", Symbol(`writePort:${validName}`));
}

/** Declares an interface to something outside that changes nothing, such as a lookup, clock, or ID generator. For any definition. */
export function readPort<TMethods extends PortMethodsConstraint<TMethods>>(
  name: string,
): ReadPort<TMethods> {
  const validName = assertValidPortName(name);
  return createPortInstance<TMethods, "read">(validName, "read", Symbol(`readPort:${validName}`));
}

/**
 * Implements a port by connecting to the outside. Pass exactly one adapter per port to
 * `app()`. An implementation that needs the transaction, request ID, or abort signal is a
 * function: `adapter(OrderRepository, ({ tx }) => ({ get, save }))`.
 */
export function adapter<TMethods, TKind extends PortKind>(
  targetPort: Port<TMethods, TKind>,
  implementation: AdapterImplementation<TMethods>,
): PortAdapter<TMethods, TKind> {
  const isObject = typeof implementation === "object" && implementation !== null;
  if (!isObject && typeof implementation !== "function") {
    throw new Error(
      `Adapter for port "${targetPort.name}" requires an object with its methods, or a function that returns one.`,
    );
  }

  return Object.freeze({
    kind: "adapter",
    port: targetPort,
    implementation,
    implement: (context: AdapterContext) =>
      typeof implementation === "function"
        ? (implementation as (context: AdapterContext) => TMethods)(context)
        : implementation,
  });
}

export type PortUses = Readonly<Record<string, Port<unknown, PortKind>>>;

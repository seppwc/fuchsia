import { isContract, type ContractDefinition } from "../../application/contracts/contract";
import { isPort, type Port, type PortAdapter, type PortKind } from "../../application/ports/ports";
import { describeIssues } from "../../domain/results/failures";
import type { LoadedContexts } from "../../node/context-loader";
import type { PlainData, Schema } from "../../schema/t";

type AnyAdapter = PortAdapter<unknown, PortKind>;

/** The ports that the app implements, each under a name for the `adapters` of the call. */
export type RequiredPorts = Readonly<Record<string, Port<unknown, PortKind>>>;

/** Definitions that are already loaded, as in the manifest that `fuchsia build --context` generates. */
export type PackagedDefinitions = Omit<LoadedContexts, "contracts">;

export interface PackagedAdapterContext<TOptions> {
  /** The name that the app gave to the context, such as for the URL of a command. */
  readonly name: string;
  readonly options: TOptions;
}

export interface ContextPackageConfig<TOptions, TRequires> {
  /** The directory of the context: `new URL(".", import.meta.url)`, or what is loaded from it. */
  readonly context: URL | PackagedDefinitions;
  /** What the app can set. It reaches the context through the `adapters` that get it. */
  readonly options?: Schema<TOptions>;
  /** The ports that the app must implement, such as repositories. */
  readonly requires?: TRequires;
  /** The adapters that the package brings itself, for every other port in use. */
  readonly adapters?: (context: PackagedAdapterContext<TOptions>) => readonly AnyAdapter[];
}

type RequiredAdapters<TRequires> = {
  readonly [K in keyof TRequires]: TRequires[K] extends Port<infer TMethods, infer TKind>
    ? PortAdapter<TMethods, TKind>
    : never;
};

/** What an app passes to a context package. */
export type ContextPackageSettings<TOptions, TRequires> = {
  /** What this app calls the context, in camelCase. It is part of URLs and stored names. */
  readonly name: string;
} & ([TOptions] extends [undefined]
  ? { readonly options?: never }
  : { readonly options: PlainData<TOptions> }) &
  ([keyof TRequires] extends [never]
    ? { readonly adapters?: never }
    : { readonly adapters: RequiredAdapters<TRequires> });

/** A context from a package, ready for the `packages` of `app()`. */
export interface PackagedContext {
  readonly kind: "packagedContext";
  readonly name: string;
  readonly contract: ContractDefinition;
  readonly context: URL | PackagedDefinitions;
  readonly adapters: readonly AnyAdapter[];
}

export interface ContextPackage<TOptions, TRequires> {
  (settings: ContextPackageSettings<TOptions, TRequires>): PackagedContext;
  /** The ports to implement: `adapter(billing.requires.mail, { ... })`. */
  readonly requires: Readonly<TRequires>;
}

const CAMEL_CASE_NAME = /^[a-z][A-Za-z0-9]*$/;

function assertName(packageLabel: string, name: unknown): asserts name is string {
  if (typeof name !== "string" || !CAMEL_CASE_NAME.test(name)) {
    throw new Error(`${packageLabel} requires a name in camelCase, such as "orderDesk".`);
  }
}

function parseOptions<TOptions>(
  packageLabel: string,
  schema: Schema<TOptions> | undefined,
  options: unknown,
): TOptions {
  if (!schema) {
    return undefined as TOptions;
  }
  const parsed = schema.parse(options);
  if (!parsed.ok) {
    throw new Error(`${packageLabel} got invalid options: ${describeIssues(parsed.issues)}`);
  }
  return parsed.value;
}

function selectRequiredAdapters(
  packageLabel: string,
  requires: RequiredPorts,
  adapters: Readonly<Record<string, AnyAdapter | undefined>>,
): AnyAdapter[] {
  const unknownName = Object.keys(adapters).find((key) => !Object.hasOwn(requires, key));
  if (unknownName !== undefined) {
    throw new Error(`${packageLabel} does not require adapters.${unknownName}.`);
  }
  return Object.entries(requires).map(([key, port]) => {
    const portAdapter = adapters[key];
    if (portAdapter?.port?.token !== port.token) {
      throw new Error(
        `${packageLabel} requires adapters.${key}, an adapter() for its port "${port.name}".`,
      );
    }
    return portAdapter;
  });
}

/**
 * Shares a context with other apps, in the `package.ts` of the context. It returns a function
 * that an app calls with a `name`, `options`, and `adapters`, for the `packages` of `app()`.
 */
export function contextPackage<
  TOptions = undefined,
  const TRequires extends RequiredPorts = Record<never, never>,
>(
  contract: ContractDefinition,
  { context, options: optionsSchema, requires, adapters }: ContextPackageConfig<TOptions, TRequires>,
): ContextPackage<TOptions, TRequires> {
  if (!isContract(contract)) {
    throw new Error("contextPackage() requires the contract() of the context.");
  }
  const packageLabel = `Context package "${contract.name}"`;
  if (typeof context !== "object" || context === null) {
    throw new Error(`${packageLabel} requires context: new URL(".", import.meta.url).`);
  }
  const requiredPorts = Object.freeze({ ...requires }) as TRequires;
  for (const [key, port] of Object.entries(requiredPorts)) {
    if (!isPort(port)) {
      throw new Error(`${packageLabel} requires.${key} must be a port.`);
    }
  }

  const configure = (settings: ContextPackageSettings<TOptions, TRequires>): PackagedContext => {
    const { name } = settings;
    assertName(packageLabel, name);
    const options = parseOptions(packageLabel, optionsSchema, settings.options);
    const chosen = (settings.adapters ?? {}) as Readonly<Record<string, AnyAdapter | undefined>>;
    return Object.freeze({
      kind: "packagedContext",
      name,
      contract,
      context,
      adapters: Object.freeze([
        ...selectRequiredAdapters(packageLabel, requiredPorts, chosen),
        ...(adapters?.({ name, options }) ?? []),
      ]),
    });
  };
  return Object.freeze(Object.assign(configure, { requires: requiredPorts }));
}

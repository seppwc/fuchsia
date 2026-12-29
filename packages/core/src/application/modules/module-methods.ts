import type { ErrorSchemas } from "../../domain/results/failures";
import type { Err, Ok } from "../../domain/results/result";
import type { Infer, PlainData } from "../../schema/t";
import type { OperationSchema } from "../operations/operation-schema";

export type ModuleSchemas = Readonly<Record<string, OperationSchema>>;

type DeclaredError<TErrors extends ErrorSchemas> = {
  readonly [K in Extract<keyof TErrors, string>]: Err<K, Infer<TErrors[K]>>;
}[Extract<keyof TErrors, string>];

/** The output, or a result to check if the schema declares errors. */
type ModuleAnswer<TOutput, TErrors extends ErrorSchemas> = [
  keyof TErrors,
] extends [never]
  ? TOutput
  : Ok<TOutput> | DeclaredError<TErrors>;

/** The methods of a module, as an adapter calls them. */
export type ModuleClient<TMethods> = {
  readonly [K in keyof TMethods]: TMethods[K] extends OperationSchema
    ? (
        input: PlainData<Infer<TMethods[K]["input"]>>,
      ) => Promise<ModuleAnswer<Infer<TMethods[K]["output"]>, TMethods[K]["errors"]>>
    : never;
};

/** What an adapter needs from the module of another context: `Accounts.pick("find")`. */
export interface ModuleMethods<TMethods = ModuleSchemas> {
  readonly kind: "moduleMethods";
  readonly module: string;
  readonly methods: TMethods;
}

export type ModuleUses = Readonly<Record<string, ModuleMethods>>;

export type BoundModules<TUses> = {
  readonly [K in keyof TUses]: TUses[K] extends ModuleMethods<infer TMethods>
    ? ModuleClient<TMethods>
    : never;
};

export function isModuleMethods(value: unknown): value is ModuleMethods {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "moduleMethods"
  );
}

import type { ErrorSchemas } from "../../domain/results/failures";
import type { Err, Ok } from "../../domain/results/result";
import type { Infer, PlainData } from "../../schema/t";
import type { OperationSchema } from "../operations/operation-schema";

export type ContractSchemas = Readonly<Record<string, OperationSchema>>;

type DeclaredError<TErrors extends ErrorSchemas> = {
  readonly [K in Extract<keyof TErrors, string>]: Err<K, Infer<TErrors[K]>>;
}[Extract<keyof TErrors, string>];

/** The output, or a result to check if the schema declares errors. */
type ContractAnswer<TOutput, TErrors extends ErrorSchemas> = [
  keyof TErrors,
] extends [never]
  ? TOutput
  : Ok<TOutput> | DeclaredError<TErrors>;

/** The methods of a contract, as an adapter calls them. */
export type ContractClient<TMethods> = {
  readonly [K in keyof TMethods]: TMethods[K] extends OperationSchema
    ? (
        input: PlainData<Infer<TMethods[K]["input"]>>,
      ) => Promise<ContractAnswer<Infer<TMethods[K]["output"]>, TMethods[K]["errors"]>>
    : never;
};

/** What an adapter needs from the contract of another context: `Accounts.pick("find")`. */
export interface ContractMethods<TMethods = ContractSchemas> {
  readonly kind: "contractMethods";
  readonly contract: string;
  readonly methods: TMethods;
}

export type ContractUses = Readonly<Record<string, ContractMethods>>;

export type BoundContracts<TUses> = {
  readonly [K in keyof TUses]: TUses[K] extends ContractMethods<infer TMethods>
    ? ContractClient<TMethods>
    : never;
};

export function isContractMethods(value: unknown): value is ContractMethods {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "contractMethods"
  );
}

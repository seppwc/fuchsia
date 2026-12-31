import type { TypeIr } from "fuchsiajs";
import type { OperationMethod } from "fuchsiajs/internal";

/** What a client has to know to call an operation. */
export interface RpcOperation {
  readonly context: string;
  readonly name: string;
  readonly method: OperationMethod;
  readonly input: TypeIr;
  readonly output: TypeIr;
  readonly errors: Readonly<Record<string, TypeIr>>;
  /** The day on which the operation is planned to be removed. */
  readonly sunset?: string;
}

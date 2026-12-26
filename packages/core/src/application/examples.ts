import type { GuardUsesOf, OperationAccess } from "./access/access";
import type { BuiltinError } from "./outcome";
import type { InferPortMethods } from "./ports/ports";

export type PortStub<TMethods> = {
  readonly [K in keyof TMethods]?:
    | TMethods[K]
    | (TMethods[K] extends (...args: never[]) => Promise<infer R>
        ? R
        : TMethods[K] extends (...args: never[]) => infer R
          ? R
          : never);
};

export type ExampleGiven<TUses, TAccess = OperationAccess> = {
  readonly [K in keyof TUses | keyof GuardUsesOf<TAccess>]?: PortStub<
    InferPortMethods<(TUses & GuardUsesOf<TAccess>)[K]>
  >;
};

export type BuiltinExampleError = Exclude<BuiltinError, "internal">;

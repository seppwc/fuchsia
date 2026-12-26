import type { InferPortMethods, Port, PortKind, ReadPort } from "./ports";
import type { InferBoundPortMethods } from "./repository";

export type BoundUses<TUses> = {
  readonly [K in keyof TUses]: InferBoundPortMethods<TUses[K]>;
};

export type CommandUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: Port<InferPortMethods<TUses[K]>, PortKind>;
};

export type QueryUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: ReadPort<InferPortMethods<TUses[K]>>;
};

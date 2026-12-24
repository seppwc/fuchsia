export const VERSION = "0.0.1";

export {
  t,
  type Id,
  type Infer,
  type Schema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema/t";
export type { SchemaDocument, TypeIr } from "./schema/type-ir";
export { value, ValueValidationError } from "./domain/value";
export { event, EventValidationError } from "./domain/event";
export { aggregate, AggregateValidationError } from "./domain/aggregate";
export type { Result } from "./domain/result";

export {
  defineRoles,
  type ActorLike,
  type PublicAccess,
  type RoleSet,
  type RolesDefinition,
} from "./application/roles";
export {
  adapter,
  port,
  readPort,
  type InferPortKind,
  type InferPortMethods,
  type Port,
  type PortAdapter,
  type PortKind,
  type PortMethod,
  type PortMethodsConstraint,
  type ReadPort,
  type WritePort,
} from "./application/ports";
export {
  isRepository,
  repository,
  type CommandRepositoryMethods,
  type CommandRepositoryPortMethods,
  type InferBoundPortMethods,
  type RepositoryBaseMethods,
  type RepositoryMethods,
  type RepositoryPort,
  type SaveConflictResult,
  type SaveResult,
} from "./application/repository";
export {
  RepositoryConflictError,
  UnitOfWork,
} from "./application/unit-of-work";
export {
  guard,
  type GuardActorOf,
  type GuardBoundUses,
  type GuardCheckContext,
  type GuardConfig,
  type GuardDefinition,
  type GuardDeny,
  type GuardDenyFn,
  type GuardDenyReason,
  type GuardRoles,
  type GuardUsesConstraint,
} from "./application/guard";
export {
  command,
  query,
  type Actor,
  type BuiltinExampleError,
  type CommandConfig,
  type CommandDefinition,
  type ExampleExpect,
  type ExampleGiven,
  type GuardInputOf,
  type GuardUsesOf,
  type OperationAccess,
  type OperationDefinition,
  type OperationExample,
  type OperationResult,
  type OperationRunContext,
  type PortStub,
  type QueryConfig,
  type QueryDefinition,
} from "./application/operation";
export {
  CONTEXT_FOLDERS,
  ContextLayout,
  type ContextFolder,
  type ContextLayer,
  type ParsedContextLocation,
  type ParsedOperationPath,
} from "./application/layout";
export {
  OperationExecutor,
  type AuthPort,
  type EventDispatcherPort,
  type OperationExecutorOptions,
  type RpcCall,
  type RpcErrorOutcome,
  type RpcOutcome,
  type RpcSuccessOutcome,
  type TransactionPort,
} from "./application/operation-executor";
export {
  isPolicy,
  policy,
  type PolicyConfig,
  type PolicyDefinition,
  type PolicyRunContext,
} from "./application/policy";
export {
  PolicyDispatcher,
  type PolicyDispatcherOptions,
} from "./application/policy-dispatcher";
export {
  runExamples,
  type ExampleFailure,
  type RunExamplesResult,
} from "./testing/run-examples";
export {
  loadContexts,
  type LoadedContexts,
} from "./node/context-loader";
export {
  serve,
  type ContextsInput,
  type FuchsiaServer,
  type ServeOptions,
} from "./http/node-server";

export const VERSION = "0.1.0";

export {
  t,
  type Id,
  type Infer,
  type Schema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema/t";
export type { OperationMethod, OperationSchemaEntry, SchemaDocument, TypeIr } from "./schema/type-ir";
export { buildSchemaDocument } from "./application/schema-document";
export { value, ValueValidationError } from "./domain/value";
export { event, EventValidationError, type DomainEvent } from "./domain/event";
export { aggregate, AggregateValidationError } from "./domain/aggregate";
export type { Fail } from "./domain/failures";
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
  writePort,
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
  type AggregateId,
  type CommandRepositoryMethods,
  type InferBoundPortMethods,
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
  type GuardAccess,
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
  type SavedState,
} from "./application/operation";
export {
  CONTEXT_FOLDERS,
  ContextLayout,
  type ContextFile,
  type ContextFolder,
  type ContextLayer,
  type ParsedContextLocation,
  type ParsedOperationPath,
  type ParsedPagePath,
  type ParsedPolicyPath,
} from "./application/layout";
export type { Authenticate, EntryPointCall } from "./application/entry-point";
export type { BuiltinError, Failure, OperationOutcome, Success } from "./application/outcome";
export {
  OperationExecutor,
  type EventDispatcherPort,
  type EventRecorderPort,
  type OperationExecutorOptions,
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
export type { PolicyDelivery, PolicyRecord } from "./application/policy-runner";
export type { CommandReceipt, IdempotencyStore } from "./application/idempotency";
export { OutboxRecorder, type ClaimedDelivery, type OutboxStore } from "./application/outbox";
export {
  DeliveryAbandonedError,
  OutboxRelay,
  type OutboxRelayOptions,
  type RelaySettings,
} from "./application/outbox-relay";
export {
  isPage,
  page,
  type PageConfig,
  type PageDef,
  type PageDefinition,
  type PageExample,
  type PageExampleExpect,
  type PageLoadContext,
  type PageRenderContext,
  type PageRenderOption,
  type Renderer,
  type TemplateLoader,
  type TemplateRenderer,
} from "./application/page";
export {
  PageExecutor,
  type PageExecutorOptions,
  type PageOutcome,
} from "./application/page-executor";
export {
  runExamples,
  type ExampleFailure,
  type ExampleRunnable,
  type RunExamplesOptions,
  type RunExamplesResult,
  type UncoveredError,
} from "./testing/run-examples";
export {
  loadContexts,
  type LoadedContexts,
} from "./node/context-loader";
export {
  serve,
  type FuchsiaServer,
  type OutboxOptions,
  type ServeOptions,
} from "./http/node-server";
export type { SessionCommandNames } from "./http/session-commands";
export {
  createCookieSession,
  parseCookies,
  type CookieSameSite,
  type CookieSession,
  type CookieSessionOptions,
  type SessionStore,
} from "./http/session-csrf";
export {
  parseTemplate,
  TemplateError,
  type BinaryOperator,
  type ExprNode,
  type ForDirective,
  type TemplateAttribute,
  type TemplateNode,
  type TextPart,
} from "./template/template-ast";

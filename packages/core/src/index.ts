export const VERSION = "0.1.0";

export {
  t,
  type Id,
  type Infer,
  type IntSchema,
  type NumberSchema,
  type OptionalSchema,
  type PlainData,
  type Schema,
  type StringSchema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema/t";
export type { OperationMethod, TypeIr } from "./schema/type-ir";
export {
  buildOpenApiDocument,
  type OpenApiDocument,
  type OpenApiOperation,
} from "./http/openapi/openapi-document";
export type { OpenApiPage, OpenApiUi } from "./http/openapi/openapi-ui";
export { readAppInfo, type AppInfo } from "./node/app-info";
export type { JsonSchema } from "./http/openapi/json-schema";
export {
  value,
  ValueValidationError,
  type CreatedValue,
  type NamedRule,
  type ValueDefinition,
  type ValueMethodContext,
} from "./domain/values/value";
export {
  entity,
  EntityValidationError,
  type EntityDefinition,
  type EntityMethodContext,
  type UpdatedEntity,
} from "./domain/entities/entity";
export {
  event,
  EventValidationError,
  type DomainEvent,
  type EventDefinition,
} from "./domain/events/event";
export { aggregate } from "./domain/aggregates/aggregate";
export type {
  ActionContext,
  AggregateDefinition,
  AggregateInstance,
  DerivedContext,
} from "./domain/aggregates/aggregate-types";
export { factory, type FactoryMethodContext } from "./domain/factories/factory";
export { strategy, StrategyValidationError } from "./domain/strategies/strategy";
export { AggregateValidationError } from "./domain/aggregates/invariants";
export type { Fail } from "./domain/results/failures";
export type { Err, Ok, Result } from "./domain/results/result";

export {
  defineRoles,
  type ActorLike,
  type PublicAccess,
  type RoleSet,
  type RolesDefinition,
} from "./application/access/roles";
export {
  adapter,
  writePort,
  readPort,
  type InferPortKind,
  type InferPortMethods,
  type Port,
  type PortAdapter,
  type PortKind,
  type AdapterContext,
  type AdapterImplementation,
  type ContractAdapter,
  type ContractAdapterContext,
  type PortMethod,
  type PortMethodsConstraint,
  type ReadPort,
  type WritePort,
} from "./application/ports/ports";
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
} from "./application/ports/repository";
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
} from "./application/access/guard";
export {
  command,
  query,
  type CommandConfig,
  type CommandDefinition,
  type ExampleExpect,
  type OperationDefinition,
  type OperationExample,
  type OperationRunContext,
  type QueryConfig,
  type QueryDefinition,
  type SavedState,
} from "./application/operations/operation";
export type { OperationSchema } from "./application/operations/operation-schema";
export {
  contract,
  isContract,
  type ContractConfig,
  type ContractDefinition,
  type ContractEvents,
} from "./application/contracts/contract";
export type {
  BoundContracts,
  ContractClient,
  ContractMethods,
  ContractSchemas,
  ContractUses,
} from "./application/contracts/contract-methods";
export { connectContracts, type ContractContexts } from "./application/contracts/connect-contracts";
export type { Actor } from "./application/access/roles";
export type { BuiltinExampleError, ExampleGiven, PortStub } from "./application/examples";
export type {
  CallerAccess,
  GuardInputOf,
  GuardUsesOf,
  InternalAccess,
  OperationAccess,
} from "./application/access/access";
export type { OperationResult } from "./application/outcome";
export {
  CONTEXT_FOLDERS,
  ContextLayout,
  type ContextFile,
  type ContextFolder,
  type ContextLayer,
  type ParsedContextLocation,
  type ParsedOperationPath,
  type ParsedPagePath,
  type ParsedSagaPath,
  type ParsedStepPath,
  type ParsedSubscriberPath,
} from "./layout/layout";
export { ImportAliases } from "./layout/import-aliases";
export { SiteLayout } from "./layout/site-layout";
export type { CallContext } from "./application/call-context";
export type { Authenticate, EntryPointCall } from "./application/entry-point";
export type { BuiltinError, Failure, OperationOutcome, Success } from "./application/outcome";
export {
  OperationExecutor,
  type OperationExecutorOptions,
} from "./application/operations/operation-executor";
export type { EventDispatcherPort, EventRecorderPort } from "./application/events/event-ports";
export type { TransactionPort } from "./application/transaction";
export {
  isSubscriber,
  subscriber,
  type SubscriberConfig,
  type SubscriberDefinition,
  type SubscriberExample,
  type SubscriberExampleExpect,
  type SubscriberRunContext,
} from "./application/subscribers/subscriber";
export {
  SubscriberDispatcher,
  type SubscriberDispatcherOptions,
} from "./application/subscribers/subscriber-dispatcher";
export {
  isSaga,
  saga,
  type SagaConfig,
  type SagaDefinition,
  type SagaExample,
  type SagaExampleExpect,
  type SagaFailedContext,
  type SagaFailure,
} from "./application/sagas/saga";
export type { OutgoingDelivery, SagaDefinitions } from "./application/sagas/saga-deliveries";
export type { SagaRecord, SagaStatus, SagaStore } from "./application/sagas/saga-store";
export {
  step,
  type SagaState,
  type StepConfig,
  type StepContext,
  type StepDefinition,
  type StepRunContext,
  type When,
} from "./application/sagas/step";
export type { Duration } from "./application/sagas/duration";
export type { SubscriberDelivery, SubscriberRecord } from "./application/subscribers/subscriber-runner";
export type { CommandReceipt, IdempotencyStore } from "./application/operations/idempotency";
export { OutboxRecorder, type ClaimedDelivery, type OutboxStore } from "./application/events/outbox";
export {
  DeliveryAbandonedError,
  OutboxRelay,
  type OutboxRelayOptions,
  type RelaySettings,
} from "./application/events/outbox-relay";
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
} from "./application/pages/page";
export {
  PageExecutor,
  type PageExecutorOptions,
  type PageOutcome,
} from "./application/pages/page-executor";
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
export { loadAdapters } from "./node/adapter-loader";
export { loadPages } from "./node/page-loader";
export type { CorsOptions } from "./http/cors/cors";
export type {
  Activity,
  ActivityResult,
  OnActivity,
  Tracing,
} from "./application/activity";
export type { HealthCheck, HealthOptions } from "./http/health/health-checks";
export type { CloseOptions } from "./http/server/shutdown";
export type {
  RateLimit,
  RateLimitedRequest,
  RateLimitExceeded,
} from "./http/rate-limit/rate-limit";
export type { SecurityHeaders } from "./http/security-headers/security-headers";
export { app, type App, type AppContexts, type AppOptions, type OutboxOptions } from "./composition/app";
export {
  contextPackage,
  type ContextPackage,
  type ContextPackageConfig,
  type ContextPackageSettings,
  type PackagedAdapterContext,
  type PackagedContext,
  type PackagedDefinitions,
  type RequiredPorts,
} from "./composition/context-packages/context-package";
export type { AppParts } from "./composition/app-parts";
export {
  serve,
  type FuchsiaServer,
  type ListenOptions,
} from "./http/server/node-server";
export { createRequestHandler } from "./http/server/request-handler";
export type {
  HttpRequest,
  HttpResponse,
  RequestHandler,
  RequestHeaders,
} from "./http/http-message";
export type { SessionCommandNames } from "./http/session/session-commands";
export {
  createCookieSession,
  type CookieSameSite,
  type CookieSession,
  type CookieSessionOptions,
} from "./http/session/cookie-session";
export { parseCookies } from "./http/session/cookies";
export type { SessionStore } from "./http/session/session-store";
export { parseTemplate } from "./template/html-parser";
export { TemplateError } from "./template/template-error";
export type {
  BinaryOperator,
  ExprNode,
  ForDirective,
  TemplateAttribute,
  TemplateNode,
  TextPart,
} from "./template/template-ast";

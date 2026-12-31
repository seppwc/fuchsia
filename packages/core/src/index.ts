export const VERSION = "0.1.0";

export {
  t,
  type Id,
  type Infer,
  type IntSchema,
  type NumberSchema,
  type OptionalSchema,
  type Schema,
  type StringSchema,
  type ValidationResult,
} from "./schema/t";
export type { TypeIr } from "./schema/type-ir";
export {
  value,
  ValueValidationError,
  type CreatedValue,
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
export { factory } from "./domain/factories/factory";
export { strategy, StrategyValidationError } from "./domain/strategies/strategy";
export { AggregateValidationError } from "./domain/aggregates/invariants";
export type { Fail } from "./domain/results/failures";
export type { Err, Ok, Result } from "./domain/results/result";

export { defineRoles, type RoleSet, type RolesDefinition } from "./application/access/roles";
export {
  adapter,
  writePort,
  readPort,
  type InferPortMethods,
  type Port,
  type PortAdapter,
  type PortKind,
  type AdapterContext,
  type ContractAdapter,
  type ReadPort,
  type WritePort,
} from "./application/ports/ports";
export {
  isRepository,
  repository,
  type CommandRepositoryMethods,
  type RepositoryMethods,
  type RepositoryPort,
} from "./application/ports/repository";
export { guard, type GuardDefinition, type GuardAccess } from "./application/access/guard";
export {
  command,
  query,
  type CommandDefinition,
  type OperationDefinition,
  type QueryDefinition,
} from "./application/operations/operation";
export { contract, isContract, type ContractDefinition } from "./application/contracts/contract";
export type { ContractMethods } from "./application/contracts/contract-methods";
export type { Actor } from "./application/access/roles";
export type { Authenticate, EntryPointCall } from "./application/entry-point";
export type { OperationOutcome } from "./application/outcome";
export type { TransactionPort } from "./application/transaction";
export {
  isSubscriber,
  subscriber,
  type SubscriberDefinition,
} from "./application/subscribers/subscriber";
export { isSaga, saga, type SagaDefinition } from "./application/sagas/saga";
export { step, type StepDefinition } from "./application/sagas/step";
export {
  isPage,
  page,
  type PageDef,
  type PageDefinition,
  type Renderer,
  type TemplateRenderer,
} from "./application/pages/page";
export { runExamples, type RunExamplesResult } from "./testing/run-examples";
export type { RateLimit } from "./http/rate-limit/rate-limit";
export { app, type App, type AppOptions } from "./composition/app";
export {
  contextPackage,
  type ContextPackage,
} from "./composition/context-packages/context-package";
export type { AppParts } from "./composition/app-parts";
export { serve, type FuchsiaServer } from "./http/server/node-server";
export { createRequestHandler } from "./http/server/request-handler";
export type { HttpRequest, HttpResponse, RequestHandler } from "./http/http-message";
export { createCookieSession, type CookieSession } from "./http/session/cookie-session";
export { parseCookies } from "./http/session/cookies";
export type { SessionStore } from "./http/session/session-store";

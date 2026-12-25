export const VERSION = "0.1.0";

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
  type ParsedPagePath,
  type ParsedPolicyPath,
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
  isPage,
  page,
  type PageConfig,
  type PageDef,
  type PageDefinition,
  type PageExample,
  type PageExampleExpect,
  type PageLoadContext,
  type PageRenderOption,
  type Renderer,
  type TemplateRenderer,
} from "./application/page";
export {
  PageExecutor,
  type PageAuthPort,
  type PageCall,
  type PageErrorOutcome,
  type PageExecutorOptions,
  type PageOutcome,
  type PageSuccessOutcome,
} from "./application/page-executor";
export {
  runExamples,
  type ExampleFailure,
  type ExampleRunnable,
  type RunExamplesOptions,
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
  type PagesInput,
  type ServeOptions,
  type SessionAuthReader,
} from "./http/node-server";
export {
  createCookieSession,
  parseCookies,
  type CookieSameSite,
  type CookieSession,
  type CookieSessionOptions,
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

/**
 * For those who connect FuchsiaJS to something else, such as a database, a monitoring tool, or
 * another way to run an app. Most apps need only `fuchsiajs`.
 */
export {
  buildOpenApiDocument,
  type OpenApiDocument,
  type OpenApiOperation,
} from "../http/openapi/openapi-document";
export type { OpenApiPage, OpenApiUi } from "../http/openapi/openapi-ui";
export type { JsonSchema } from "../http/openapi/json-schema";
export { RepositoryConflictError, UnitOfWork } from "../application/unit-of-work";
export { connectContracts } from "../application/contracts/connect-contracts";
export { OperationExecutor } from "../application/operations/operation-executor";
export type { CommandReceipt, IdempotencyStore } from "../application/operations/idempotency";
export { PageExecutor, type PageOutcome } from "../application/pages/page-executor";
export type { EventDispatcherPort } from "../application/events/event-ports";
export { OutboxRecorder, type ClaimedDelivery, type OutboxStore } from "../application/events/outbox";
export { DeliveryAbandonedError, OutboxRelay } from "../application/events/outbox-relay";
export { SubscriberDispatcher } from "../application/subscribers/subscriber-dispatcher";
export type { SubscriberDelivery } from "../application/subscribers/subscriber-runner";
export type { SagaRecord, SagaStore } from "../application/sagas/saga-store";
export type { Activity, ActivityResult, Tracing } from "../application/activity";
export { loadContexts, type LoadedContexts } from "../node/context-loader";
export { loadAdapters } from "../node/adapter-loader";
export { loadPages } from "../node/page-loader";

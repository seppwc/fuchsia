import {
  connectContracts,
  loadContexts,
  OperationExecutor,
  OutboxRelay,
  PageExecutor,
  SubscriberDispatcher,
  UnitOfWork,
  buildOpenApiDocument,
  loadAdapters,
  loadPages,
  OutboxRecorder,
} from "fuchsiajs/runtime";
import { place, orderPage, tell } from "./operations.ts";
import { clock, orders, Orders } from "./ports.ts";
export const executor = new OperationExecutor({ operations: { place }, adapters: [clock, orders] });
export const outcome = () => executor.execute({ name: "place", input: {}, actor: null });
export const pages = new PageExecutor({ pages: { orderPage } });
export const shown = () => pages.execute({ name: "orderPage", input: {}, actor: null });
export const dispatcher = new SubscriberDispatcher({ subscribers: { tell }, adapters: [] });
export const contexts = () => loadContexts("x");
export const adapters = () => loadAdapters("x");
export const sitePages = () => loadPages("x");
export const connected = connectContracts([clock], { operations: {}, contracts: {} });
export const unitOfWork = new UnitOfWork(null);
export const boundOrders = unitOfWork.bindRepository(Orders, {
  get: async () => null,
  save: async () => undefined,
});
export const openApiDocument = buildOpenApiDocument({ place }, { name: "x", version: "1" });
export const createRelay = (options: ConstructorParameters<typeof OutboxRelay>[0]) =>
  new OutboxRelay(options);
export const createRecorder = (...settings: ConstructorParameters<typeof OutboxRecorder>) =>
  new OutboxRecorder(...settings);

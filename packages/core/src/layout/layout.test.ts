import { describe, expect, it } from "vitest";
import { ContextLayout, type ContextLayer } from "./layout";

describe("ContextLayout", () => {
  it.each([
    { filePath: "src/access/roles.ts", expected: true },
    { filePath: "/workspace/app/src/access/roles.ts", expected: true },
    { filePath: "/workspace/other/src/access/roles.ts", expected: false },
    { filePath: "src/access/authenticate.ts", expected: false },
    { filePath: "src/contexts/ordering/access/roles.ts", expected: false },
  ])("tells whether $filePath defines the roles", ({ filePath, expected }) => {
    expect(ContextLayout.isRolesFile(filePath, "/workspace/app")).toBe(expected);
  });

  it.each([
    { filePath: "src/shared/money.ts", expected: true },
    { filePath: "/workspace/app/src/shared/text/slugify.ts", expected: true },
    { filePath: "/workspace/other/src/shared/money.ts", expected: false },
    { filePath: "src/shared/money.test.ts", expected: false },
    { filePath: "src/utils/money.ts", expected: false },
    { filePath: "src/contexts/shared/domain/money.ts", expected: false },
  ])("tells whether $filePath is shared by contexts", ({ filePath, expected }) => {
    expect(ContextLayout.isSharedFile(filePath, "/workspace/app")).toBe(expected);
  });

  it.each([
    {
      filePath: "ordering/operations/place-order.op.ts",
      expected: "ordering.placeOrder",
    },
    {
      filePath: "src/contexts/ordering/operations/get-order-by-id.op.ts",
      expected: "ordering.getOrderById",
    },
    {
      filePath: "/workspace/app/src/contexts/billing/operations/ping.op.ts",
      expected: "billing.ping",
    },
    {
      filePath: "src\\contexts\\inventory\\operations\\reserve-stock.op.ts",
      expected: "inventory.reserveStock",
    },
    {
      filePath: "dist/contexts/ordering/operations/place-order.op.mjs",
      expected: "ordering.placeOrder",
    },
  ])("derives RPC name $expected from $filePath", ({ filePath, expected }) => {
    expect(ContextLayout.operationRpcName(filePath)).toBe(expected);
  });

  it.each([
    "ordering/place-order.op.ts",
    "ordering/operations/place-order.ts",
    "ordering/operations/nested/place-order.op.ts",
    "ordering/operations/PlaceOrder.op.ts",
    "",
  ])("throws on invalid operation path %s", (invalidPath) => {
    expect(() => ContextLayout.operationRpcName(invalidPath)).toThrow();
  });

  it.each<{
    from: ContextLayer;
    to: ContextLayer;
    sameContext: boolean;
    expected: boolean;
  }>([
    { from: "domain", to: "domain", sameContext: true, expected: true },
    { from: "domain", to: "ports", sameContext: true, expected: false },
    { from: "domain", to: "adapters", sameContext: true, expected: false },
    { from: "operations", to: "ports", sameContext: true, expected: true },
    { from: "operations", to: "adapters", sameContext: true, expected: false },
    { from: "operations", to: "operations", sameContext: true, expected: false },
    { from: "pages", to: "ports", sameContext: true, expected: true },
    { from: "pages", to: "operations", sameContext: true, expected: false },
    { from: "subscribers", to: "events", sameContext: true, expected: true },
    { from: "subscribers", to: "events", sameContext: false, expected: true },
    { from: "subscribers", to: "domain", sameContext: false, expected: false },
    { from: "operations", to: "events", sameContext: false, expected: false },
    { from: "sagas", to: "events", sameContext: false, expected: true },
    { from: "sagas", to: "adapters", sameContext: true, expected: false },
    { from: "domain", to: "events", sameContext: false, expected: false },
  ])(
    "isImportAllowed($from, $to, sameContext=$sameContext) === $expected",
    ({ from, to, sameContext, expected }) => {
      expect(ContextLayout.isImportAllowed(from, to, sameContext)).toBe(expected);
    },
  );

  it.each<{
    filePath: string;
    projectRoot?: string;
    expected: { context: string; layer: ContextLayer } | null;
  }>([
    {
      filePath: "src/contexts/ordering/domain/order.ts",
      expected: { context: "ordering", layer: "domain" },
    },
    {
      filePath: "src/contexts/ordering/events.ts",
      expected: { context: "ordering", layer: "events" },
    },
    {
      filePath: "src\\contexts\\inventory\\subscribers\\on-order.subscriber.ts",
      expected: { context: "inventory", layer: "subscribers" },
    },
    {
      filePath: "/workspace/app/src/contexts/billing/ports/gateway.ts",
      projectRoot: "/workspace/app",
      expected: { context: "billing", layer: "ports" },
    },
    {
      filePath: "/workspace/app/src/contexts/billing/events.mjs",
      projectRoot: "/workspace/app",
      expected: { context: "billing", layer: "events" },
    },
    {
      filePath: "/other/src/contexts/billing/domain/invoice.ts",
      projectRoot: "/workspace/app",
      expected: null,
    },
    {
      filePath: "src/contexts/ordering/unknown/foo.ts",
      expected: null,
    },
    {
      filePath: "src/shared/utils.ts",
      expected: null,
    },
    {
      filePath: "src/contexts/ordering/domain/order.test.ts",
      expected: null,
    },
  ])(
    "parseLocation($filePath, $projectRoot) === $expected",
    ({ filePath, projectRoot, expected }) => {
      expect(ContextLayout.parseLocation(filePath, projectRoot)).toEqual(expected);
    },
  );

  it.each([
    {
      filePath: "src/contexts/order-management/pages/order-list.page.ts",
      expected: {
        context: "orderManagement",
        page: "orderList",
        pageName: "orderManagement.orderList",
        slug: "order-list",
      },
    },
    {
      filePath: "contexts\\billing\\pages\\invoice-detail.page.mjs",
      expected: {
        context: "billing",
        page: "invoiceDetail",
        pageName: "billing.invoiceDetail",
        slug: "invoice-detail",
      },
    },
    {
      filePath: "contexts/billing/operations/get-invoice.op.ts",
      expected: null,
    },
  ])("parsePagePath($filePath) === $expected", ({ filePath, expected }) => {
    expect(ContextLayout.parsePagePath(filePath)).toEqual(expected);
  });

  it.each([
    {
      filePath: "src/contexts/inventory/subscribers/reserve-stock.subscriber.ts",
      expected: {
        context: "inventory",
        subscriber: "reserveStock",
        subscriberName: "inventory.reserveStock",
        slug: "reserve-stock",
      },
    },
    {
      filePath: "contexts\\order-management\\subscribers\\send-email.subscriber.mjs",
      expected: {
        context: "orderManagement",
        subscriber: "sendEmail",
        subscriberName: "orderManagement.sendEmail",
        slug: "send-email",
      },
    },
    {
      filePath: "contexts/inventory/pages/stock.page.ts",
      expected: null,
    },
  ])("parseSubscriberPath($filePath) === $expected", ({ filePath, expected }) => {
    expect(ContextLayout.parseSubscriberPath(filePath)).toEqual(expected);
  });

  it.each([
    [
      "src/contexts/order-desk/sagas/fulfil-order/steps/reserve-stock.step.ts",
      { context: "orderDesk", saga: "fulfilOrder", step: "reserveStock" },
    ],
    ["src/contexts/order-desk/sagas/fulfil-order/fulfil-order.saga.ts", null],
  ])("parseStepPath(%s) === %j", (filePath, expected) => {
    expect(ContextLayout.parseStepPath(filePath)).toEqual(expected);
  });

  it.each([
    ["ordering/operations/place-order.op.ts", "operation", "ordering.placeOrder", "placeOrder"],
    ["order-desk/pages/order-list.page.ts", "page", "orderDesk.orderList", "orderList"],
    ["ordering/subscribers/send-receipt.subscriber.ts", "subscriber", "ordering.sendReceipt", "sendReceipt"],
    ["order-desk/sagas/fulfil-order/fulfil-order.saga.ts", "saga", "orderDesk.fulfilOrder", "fulfilOrder"],
  ])("classifies %s as the %s %s, exported as %s", (path, entry, name, exportName) => {
    expect(ContextLayout.classify(path)).toEqual({ kind: "entry", entry, name, exportName });
  });

  it.each([
    "ordering/events.ts",
    "ordering/domain/order.ts",
    "ordering/domain/order.test.ts",
    "ordering/pages/order-list.html",
    "ordering/pages/components/order-row.tsx",
    "ordering/sagas/fulfil-order/fulfil-order.state.ts",
    "ordering/sagas/fulfil-order/steps/reserve-stock.step.ts",
    "ordering/schemas.ts",
    "ordering/adapters/sql-orders.adapter.ts",
  ])("classifies %s as a support file", (path) => {
    expect(ContextLayout.classify(path)).toEqual({ kind: "support" });
  });

  it("classifies the index.ts of a context as its contract", () => {
    expect(ContextLayout.classify("order-history/index.ts")).toEqual({
      kind: "entry",
      entry: "contract",
      name: "orderHistory",
      exportName: "OrderHistory",
    });
  });

  it.each([
    ["roles.ts", "Files must be inside a context"],
    ["Ordering/domain/order.ts", "must be kebab-case"],
    ["ordering/adapters/SqlOrders.adapter.ts", "adapters/<name>.adapter.ts"],
    ["ordering/helpers.ts", "Only index.ts, schemas.ts, events.ts, and package.ts"],
    ["ordering/services/pricing.ts", 'Unknown folder "services"'],
    ["ordering/operations/placeOrder.op.ts", "operations/<name>.op.ts"],
    ["ordering/operations/nested/place-order.op.ts", "operations/<name>.op.ts"],
    ["ordering/pages/order-list.ts", "pages/<name>.page.ts"],
    ["ordering/subscribers/send-receipt.ts", "subscribers/<name>.subscriber.ts"],
    ["ordering/sagas/fulfil-order.saga.ts", "sagas/<name>/<name>.saga.ts"],
    ["ordering/sagas/fulfil-order/ship-order.saga.ts", "sagas/<name>/<name>.saga.ts"],
    ["ordering/sagas/fulfil-order/reserve-stock.step.ts", "steps/<step>.step.ts"],
  ])("classifies %s as misplaced", (path, reason) => {
    expect(ContextLayout.classify(path)).toEqual({
      kind: "misplaced",
      reason: expect.stringContaining(reason),
    });
  });
});

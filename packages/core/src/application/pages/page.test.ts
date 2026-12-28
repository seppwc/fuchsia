import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import { t } from "../../schema/t";
import { runExamples } from "../../testing/run-examples";
import { app } from "../../composition/app";
import { serve } from "../../http/server/node-server";
import { fileTemplateLoader } from "../../node/template-file";
import { HtmlTemplateRenderer } from "../../template/html-renderer";
import { guard } from "../access/guard";
import { page, type Renderer } from "./page";
import { PageExecutor } from "./page-executor";
import { writePort, readPort } from "../ports/ports";
import { defineRoles } from "../access/roles";

const roles = defineRoles("customer", "staff");

const OrderViews = readPort<{
  list(): Promise<readonly { id: string }[]>;
}>("orderViews");

const OrderStore = writePort<{
  save(id: string): Promise<void>;
}>("orderStore");

interface FakeVNode {
  readonly tag: string;
  readonly text: string;
}

describe("page", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects pages with both template and view via @ts-expect-error", () => {
    expect(() =>
      // @ts-expect-error both template and view cannot be specified
      page({
        access: "public",
        input: t.object({}),
        data: t.object({ title: t.string() }),
        errors: {},
        uses: { views: OrderViews },
        template: "./orders.html",
        view: (data: { title: string }) => ({ title: data.title }),
        load: ({ ok }) => ok({ title: "Orders" }),
        examples: [
          {
            name: "renders",
            input: {},
            actor: null,
            expect: { contains: "Orders" },
          },
        ],
      }),
    ).toThrow(/template.*view/i);
  });

  it("rejects pages with neither template nor view via @ts-expect-error", () => {
    expect(() =>
      // @ts-expect-error one of template or view is required
      page({
        access: "public",
        input: t.object({}),
        data: t.object({ title: t.string() }),
        errors: {},
        uses: { views: OrderViews },
        load: ({ ok }) => ok({ title: "Orders" }),
        examples: [
          {
            name: "renders",
            input: {},
            actor: null,
            expect: { contains: "Orders" },
          },
        ],
      }),
    ).toThrow(/template.*view/i);
  });

  it("rejects write ports on page() via @ts-expect-error", () => {
    expect(() =>
      page({
        access: roles.any("customer"),
        input: t.object({}),
        data: t.object({ title: t.string() }),
        errors: {},
        // @ts-expect-error write ports are forbidden on page()
        uses: { store: OrderStore },
        template: "./orders.html",
        load: ({ ok }) => ok({ title: "Orders" }),
        examples: [
          {
            name: "renders",
            input: {},
            actor: { id: "cust_1", role: "customer" },
            expect: { contains: "Orders" },
          },
        ],
      }),
    ).toThrow(/readPort/i);
  });

  it("executes a template page via PageExecutor", async () => {
    const templatePage = createOrderListPage();
    expectTypeOf(templatePage.kind).toEqualTypeOf<"page">();

    const executor = new PageExecutor({
      pages: { "ordering.list": templatePage },
      adapters: [
        {
          kind: "adapter",
          port: OrderViews,
          implementation: { list: async () => [{ id: "ord_9" }] },
        },
      ],
      templateLoader: fileTemplateLoader,
      templateRenderer: new HtmlTemplateRenderer(),
    });

    const outcome = await executor.execute({
      name: "ordering.list",
      input: { filter: "all" },
      actor: null,
    });

    expect(outcome).toEqual({
      ok: true,
      html: "<h1>Filter: all</h1><ul><li>ord_9</li></ul>",
      data: { heading: "Filter: all", items: [{ id: "ord_9" }] },
    });
  });

  it("executes a view page via PageExecutor with custom Renderer<View>", async () => {
    const viewPage = createDashboardPage();
    expectTypeOf(viewPage.kind).toEqualTypeOf<"page">();
    const customRenderer: Renderer<FakeVNode> = {
      render: (node) => `<${node.tag}>${node.text}</${node.tag}>`,
    };

    const executor = new PageExecutor({
      pages: { "ordering.dashboard": viewPage },
      renderer: customRenderer,
    });

    const outcome = await executor.execute({
      name: "ordering.dashboard",
      input: { title: "Admin" },
      actor: { id: "staff_1", role: "staff" },
    });

    expect(outcome).toEqual({
      ok: true,
      html: "<h2>Admin</h2>",
      data: { title: "Admin" },
    });
  });

  it("passes page examples with contains assertion in runExamples", async () => {
    const customRenderer: Renderer<FakeVNode> = {
      render: (node) => `<${node.tag}>${node.text}</${node.tag}>`,
    };

    const exampleResult = await runExamples(
      {
        "ordering.list": createOrderListPage(),
        "ordering.dashboard": createDashboardPage(),
      },
      { renderer: customRenderer },
    );

    expect(exampleResult).toEqual({
      ok: true,
      total: 2,
      passed: 2,
      failed: 0,
      failures: [],
      uncoveredErrors: [],
    });
  });

  it("returns unauthenticated when a guarded page is called without an actor", async () => {
    const executor = createGuardedDetailExecutor();

    const outcome = await executor.execute({
      name: "ordering.detail",
      input: { orderId: "ord_1" },
      actor: null,
    });

    expect(outcome).toEqual({ ok: false, error: "unauthenticated" });
  });

  it("returns notFound when a page guard denies with notFound", async () => {
    const executor = createGuardedDetailExecutor();

    const outcome = await executor.execute({
      name: "ordering.detail",
      input: { orderId: "ord_missing" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "notFound" });
  });

  it("returns the declared error when a page load fails", async () => {
    const executor = createGuardedDetailExecutor();

    const outcome = await executor.execute({
      name: "ordering.detail",
      input: { orderId: "ord_archived" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({
      ok: false,
      error: "archived",
      data: { orderId: "ord_archived" },
    });
  });

  it("executes a guarded page when access and guard succeed", async () => {
    const executor = createGuardedDetailExecutor();

    const outcome = await executor.execute({
      name: "ordering.detail",
      input: { orderId: "ord_1" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({
      ok: true,
      html: "<p>ord_1:cust_1</p>",
      data: { summary: "ord_1:cust_1" },
    });
  });

  it("reports contains mismatch in runExamples for pages", async () => {
    const helloPage = page({
      access: "public",
      input: t.object({}),
      data: t.object({ name: t.string() }),
      errors: {},
      uses: {},
      template: writeTemplate("<p>Hello {{ name }}</p>"),
      load: ({ ok }) => ok({ name: "World" }),
      examples: [
        {
          name: "missing expected text",
          input: {},
          actor: null,
          expect: { contains: "Goodbye" },
        },
      ],
    });

    const result = await runExamples({ "site.hello": helloPage });

    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.failures[0]).toMatchObject({
      operationName: "site.hello",
      exampleName: "missing expected text",
    });
    expect(result.failures[0]?.message).toContain("Goodbye");
  });

  it("reads the template from a file: URL", async () => {
    const templateUrl = pathToFileURL(writeTemplate("<p>Hello {{ name }}</p>"));
    const helloPage = createHelloPage(templateUrl);

    const result = await runExamples({ "site.hello": helloPage });

    expect(result.failures).toEqual([]);
  });

  it.each(["./hello.html", "<p>Hello {{ name }}</p>"])(
    "rejects template %s when the page file location is unknown",
    async (template) => {
      const pages = { "site.hello": createHelloPage(template) };

      await expect(serve(app({ contexts: { pages } }), { port: 0 })).rejects.toThrow(
        /absolute path or a file: URL/,
      );
    },
  );

  function createHelloPage(template: string | URL) {
    return page({
      access: "public",
      input: t.object({}),
      data: t.object({ name: t.string() }),
      errors: {},
      uses: {},
      template,
      load: ({ ok }) => ok({ name: "World" }),
      examples: [
        { name: "greets", input: {}, expect: { contains: "<p>Hello World</p>" } },
      ],
    });
  }

  function writeTemplate(html: string): string {
    const dir = mkdtempSync(join(tmpdir(), "fuchsia-template-"));
    tempDirs.push(dir);
    const templatePath = join(dir, "page.html");
    writeFileSync(templatePath, html, "utf8");
    return templatePath;
  }

  function createOrderListPage() {
    return page({
      access: "public",
      input: t.object({ filter: t.string() }),
      data: t.object({
        heading: t.string(),
        items: t.array(t.object({ id: t.string() })),
      }),
      errors: {},
      uses: { views: OrderViews },
      template: writeTemplate(
        '<h1>{{ heading }}</h1><ul><li for="item in items">{{ item.id }}</li></ul>',
      ),
      async load({ input, uses, ok }) {
        const items = await uses.views.list();
        return ok({ heading: `Filter: ${input.filter}`, items: [...items] });
      },
      examples: [
        {
          name: "renders filtered heading and items",
          input: { filter: "open" },
          actor: null,
          given: {
            views: { list: [{ id: "ord_1" }, { id: "ord_2" }] },
          },
          expect: { contains: "ord_2" },
        },
      ],
    });
  }

  function createDashboardPage() {
    return page({
      access: roles.any("staff"),
      input: t.object({ title: t.string() }),
      data: t.object({ title: t.string() }),
      errors: {},
      uses: {},
      view: (data): FakeVNode => ({ tag: "h2", text: data.title }),
      load: ({ input, ok }) => ok({ title: input.title }),
      examples: [
        {
          name: "renders custom view via Renderer<View>",
          input: { title: "Staff Dashboard" },
          actor: { id: "staff_1", role: "staff" },
          expect: { contains: "<h2>Staff Dashboard</h2>" },
        },
      ],
    });
  }

  function createGuardedDetailExecutor() {
    const canViewOrder = guard({
      access: roles.any("customer"),
      input: t.object({ orderId: t.string() }),
      uses: { views: OrderViews },
      async check({ input, actor, uses, deny }) {
        const rows = await uses.views.list();
        if (!rows.some((row) => row.id === input.orderId)) {
          return deny.notFound();
        }
        return { orderId: input.orderId, ownerId: actor.id };
      },
    });

    const detailPage = page({
      access: canViewOrder,
      input: t.object({ orderId: t.string() }),
      data: t.object({ summary: t.string() }),
      errors: {
        archived: t.object({ orderId: t.string() }),
      },
      uses: {},
      template: writeTemplate("<p>{{ summary }}</p>"),
      load({ resource, ok, fail }) {
        if (resource.orderId === "ord_archived") {
          return fail.archived({ orderId: resource.orderId });
        }
        return ok({ summary: `${resource.orderId}:${resource.ownerId}` });
      },
      examples: [
        {
          name: "renders guarded page",
          input: { orderId: "ord_1" },
          actor: { id: "cust_1", role: "customer" },
          given: { views: { list: [{ id: "ord_1" }] } },
          expect: { contains: "ord_1:cust_1" },
        },
      ],
    });

    return new PageExecutor({
      pages: { "ordering.detail": detailPage },
      adapters: [
        {
          kind: "adapter",
          port: OrderViews,
          implementation: { list: async () => [{ id: "ord_1" }, { id: "ord_archived" }] },
        },
      ],
      templateLoader: fileTemplateLoader,
      templateRenderer: new HtmlTemplateRenderer(),
    });
  }
});

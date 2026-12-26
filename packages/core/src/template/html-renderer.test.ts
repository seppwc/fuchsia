import { describe, expect, it } from "vitest";
import { HtmlTemplateRenderer, TemplateError } from "./html-renderer";

describe("HtmlTemplateRenderer", () => {
  it("renders interpolations, for loops, and if branches with HTML escaping", () => {
    const renderer = new HtmlTemplateRenderer();
    const template = [
      "<!doctype html>",
      "<title>{{ title }}</title>",
      '<link rel="stylesheet" href="/public/styles.css">',
      "<ul>",
      '  <li for="order in orders" data-id="{{ order.orderId }}">{{ order.orderId }}: {{ order.status }}</li>',
      "</ul>",
      '<p if="orders.length == 0">No orders yet.</p>',
    ].join("\n");

    const populatedHtml = renderer.render(template, {
      title: 'My <Orders> & "Quotes"',
      orders: [
        { orderId: "ord_1", status: "placed" },
        { orderId: "ord_2", status: "<script>alert(1)</script>" },
      ],
    });
    const emptyHtml = renderer.render(template, {
      title: "Empty",
      orders: [],
    });

    expect(populatedHtml).toContain(
      "<title>My &lt;Orders&gt; &amp; &quot;Quotes&quot;</title>",
    );
    expect(populatedHtml).toContain(
      '<link rel="stylesheet" href="/public/styles.css">',
    );
    expect(populatedHtml).toContain(
      '<li data-id="ord_1">ord_1: placed</li>',
    );
    expect(populatedHtml).toContain(
      '<li data-id="ord_2">ord_2: &lt;script&gt;alert(1)&lt;/script&gt;</li>',
    );
    expect(populatedHtml).not.toContain("No orders yet.");
    expect(emptyHtml).toContain("<p>No orders yet.</p>");
  });

  it.each(["https://cdn.example.com", "//cdn.example.com"])(
    "allows interpolation in a /public/ path of another site (%s)",
    (origin) => {
      const html = new HtmlTemplateRenderer().render(
        `<img src="${origin}/public/{{ file }}">`,
        { file: "logo.png" },
      );

      expect(html).toBe(`<img src="${origin}/public/logo.png">`);
    },
  );

  it.each([
    ["inline script tag", "<script>alert(1)</script>"],
    ["script tag with interpolation", "<script>const x = '{{ name }}';</script>"],
    ["inline event handler", '<button onclick="alert(1)">Click</button>'],
    ["static javascript: href", '<a href="javascript:alert(1)">Link</a>'],
    ["entity-encoded javascript: href", '<a href="javascript&#58;alert(1)">Link</a>'],
    ["dynamic /public/ src", '<img src="/public/{{ file }}">'],
    ["dynamic /public/ href", '<link rel="stylesheet" href="/public/{{ theme }}.css">'],
    ["dynamic /public/ in a style", '<p style="background:url(/public/{{ file }})"></p>'],
    ["function call expression", "<p>{{ fn() }}</p>"],
    ["prototype property access", "<p>{{ user.__proto__ }}</p>"],
  ])(
    "rejects unsafe script contexts, javascript: URLs, and dynamic /public/ paths (%s)",
    (_label, unsafeTemplate) => {
      const renderer = new HtmlTemplateRenderer();

      expect(() =>
        renderer.render(unsafeTemplate, {
          name: "alice",
          file: "logo.svg",
          theme: "dark",
          user: {},
        }),
      ).toThrow(TemplateError);
    },
  );

  it("rejects interpolated javascript: URLs at render time", () => {
    const renderer = new HtmlTemplateRenderer();

    expect(() =>
      renderer.render('<a href="{{ url }}">Link</a>', {
        url: "  JaVaScRiPt:alert(1)",
      }),
    ).toThrow(TemplateError);
  });

  it.each([
    ['<form method="post"></form>', true],
    ['<form METHOD="POST" action="/rpc/orders.place"></form>', true],
    ['<form method="post" action="{{ url }}"></form>', false],
    ['<form method="post" action="https://pay.example/checkout"></form>', false],
    ['<form method="post" action="//pay.example/checkout"></form>', false],
    ['<form action="/search"></form>', false],
  ])("adds the CSRF token only to forms that post to this site (%s)", (template, expected) => {
    const renderer = new HtmlTemplateRenderer();

    const html = renderer.render(template, { url: "/\\evil.example" }, { csrfToken: "tok.1" });

    expect(html.includes('<input type="hidden" name="_csrf" value="tok.1">')).toBe(expected);
  });
});

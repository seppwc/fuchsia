import { describe, expect, it } from "vitest";
import { createOperationRequest } from "./operation-request";

describe("createOperationRequest", () => {
  it("puts the input of a GET in the query string", () => {
    const request = createOperationRequest(
      { method: "GET", url: "rpc/billing.search" },
      '{ "text": "a&b", "ids": ["1", "2"] }',
      { bearerToken: "" },
    );

    expect(request).toEqual({
      url: "rpc/billing.search?text=a%26b&ids=1&ids=2",
      init: { method: "GET", headers: {} },
    });
  });

  it("sends the input of a POST as JSON, with the credentials", () => {
    const request = createOperationRequest(
      { method: "POST", url: "rpc/billing.issueInvoice" },
      '{ "customerId": "ada" }',
      { bearerToken: "jwt", csrfToken: "csrf" },
    );

    expect(request).toEqual({
      url: "rpc/billing.issueInvoice",
      init: {
        method: "POST",
        headers: {
          authorization: "Bearer jwt",
          "x-csrf-token": "csrf",
          "content-type": "application/json",
        },
        body: '{"customerId":"ada"}',
      },
    });
  });

  it("refuses input that is not JSON", () => {
    expect(() =>
      createOperationRequest({ method: "POST", url: "rpc/a.b" }, "{ customerId", { bearerToken: "" }),
    ).toThrow(SyntaxError);
  });
});

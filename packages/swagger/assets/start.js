const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;

SwaggerUIBundle({
  url: "openapi.json",
  dom_id: "#swagger-ui",
  // By default, the page sends the URL of the document to validator.swagger.io.
  validatorUrl: null,
  requestInterceptor(request) {
    if (csrfToken && new URL(request.url, location.href).origin === location.origin) {
      request.headers["x-csrf-token"] = csrfToken;
    }
    return request;
  },
});

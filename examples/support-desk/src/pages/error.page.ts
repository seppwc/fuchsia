import { page, t } from "fuchsiajs";

export const error = page({
  access: "public",
  input: t.object({ status: t.int(), error: t.string() }),
  data: t.object({ error: t.string() }),
  errors: {},
  uses: {},
  load: ({ input, ok }) => ok({ error: input.error }),
  template: "./error.html",
  examples: [
    {
      name: "asks visitors to sign in",
      input: { status: 401, error: "unauthenticated" },
      expect: { contains: "Sign in to see this page" },
    },
    {
      name: "explains a page for someone else",
      input: { status: 403, error: "forbidden" },
      expect: { contains: "This page is not for your account" },
    },
    {
      name: "explains a missing page",
      input: { status: 404, error: "notFound" },
      expect: { contains: "There is nothing here" },
    },
    {
      name: "covers everything else",
      input: { status: 500, error: "internal" },
      expect: { contains: "Something went wrong" },
    },
  ],
});

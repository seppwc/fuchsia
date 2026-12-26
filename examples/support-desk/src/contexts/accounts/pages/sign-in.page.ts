import { page, t } from "fuchsiajs";

export const signIn = page({
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({}),
  template: "./sign-in.html",
  examples: [{ name: "offers the demo accounts", input: {}, expect: { contains: "Ada" } }],
});

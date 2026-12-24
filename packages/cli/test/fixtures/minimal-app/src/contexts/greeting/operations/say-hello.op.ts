import { query, t } from "@fuchsiajs/core";

export default query({
  access: "public",
  input: t.object({
    name: t.string(),
  }),
  output: t.object({
    greeting: t.string(),
  }),
  errors: {},
  uses: {},
  async run({ input, ok }) {
    return ok({ greeting: `Hello, ${input.name}` });
  },
  examples: [
    {
      name: "greets by name",
      input: { name: "Fuchsia" },
      expect: {
        output: { greeting: "Hello, Fuchsia" },
      },
    },
  ],
});

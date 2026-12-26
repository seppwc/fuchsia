import { command, t } from "fuchsiajs";

export const signOut = command({
  access: "public",
  input: t.object({}),
  output: t.object({}),
  errors: {},
  uses: {},
  run: ({ ok }) => ok({}),
  examples: [{ name: "signs out", input: {}, expect: { output: {} } }],
});

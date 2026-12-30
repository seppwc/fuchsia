import { t } from "fuchsiajs";

export const findAccountSchema = {
  input: t.object({ accountId: t.string() }),
  output: t.nullable(t.object({ id: t.string(), displayName: t.string() })),
  errors: {},
};

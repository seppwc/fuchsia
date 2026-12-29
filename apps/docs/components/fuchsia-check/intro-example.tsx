import React from "react";
import { CheckResult, type Mistake } from "./check-result";
import styles from "./intro-example.module.css";

const DATABASE_IN_ENDPOINT: Mistake = {
  file: "src/contexts/shop/operations/list-products.op.ts",
  firstLine: 1,
  line: 2,
  column: 1,
  source: `import { query, t } from "fuchsiajs";
import { database } from "../../../database.ts";

export const listProducts = query({
  access: "public",
  schema: {
    input: t.object({}),
    output: t.array(t.object({ name: t.string(), price: t.int() })),
    errors: {},
  },
  uses: {},
  async run({ ok }) {
    return ok(await database.query("SELECT name, price FROM products"));
  },
  examples: [
    {
      name: "lists products",
      input: {},
      expect: { output: [{ name: "Mug", price: 12 }] },
    },
  ],
});`,
  rule: "context-boundary",
  message:
    'Layer "operations" in context "shop" cannot import a project file outside the context layout; only adapters may.',
  fix: "Put code without I/O in a layer of this context, or in src/shared/ if other contexts need it. Put the rest behind a port, and import it from the adapter.",
};

/** One file with a mistake, for the introduction. */
export function IntroExample() {
  return (
    <div className={styles.frame}>
      <CheckResult mistake={DATABASE_IN_ENDPOINT} />
    </div>
  );
}

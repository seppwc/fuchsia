import React from "react";
import { CheckResult, type Mistake } from "./check-result";
import styles from "./intro-example.module.css";

const CLOCK_IN_DOMAIN: Mistake = {
  file: "src/contexts/billing/domain/payment.ts",
  firstLine: 1,
  line: 11,
  column: 17,
  source: `import { aggregate, t } from "fuchsiajs";

export const Payment = aggregate("Payment", {
  state: t.object({ id: t.id("payment"), paidAt: t.nullable(t.date()) }),
  errors: { alreadyPaid: t.void() },
  actions: {
    pay({ state, fail }) {
      if (state.paidAt) return fail.alreadyPaid();
      return {
        ...state,
        paidAt: new Date(),
      };
    },
  },
});`,
  rule: "no-domain-io",
  message: "Domain modules must not use new Date().",
  fix: "Pass the current time as a parameter from the operation or a clock port.",
};

/** One file with a mistake, for the introduction. */
export function IntroExample() {
  return (
    <div className={styles.frame}>
      <CheckResult mistake={CLOCK_IN_DOMAIN} />
    </div>
  );
}

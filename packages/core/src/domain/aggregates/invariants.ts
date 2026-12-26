import type { ValidationIssue } from "../../schema/t";

export class AggregateValidationError extends Error {
  readonly aggregateName: string;
  readonly issues: readonly ValidationIssue[];

  constructor(aggregateName: string, issues: readonly ValidationIssue[]) {
    const summary = issues.map((issue) => issue.message).join("; ");
    super(`Invalid ${aggregateName}: ${summary}`);
    this.name = "AggregateValidationError";
    this.aggregateName = aggregateName;
    this.issues = issues;
  }
}

export interface AggregateInvariant<State> {
  readonly check: (state: Readonly<State>) => boolean;
  readonly message: string;
  readonly path?: readonly (string | number)[];
}

export function checkInvariants<State>(
  state: Readonly<State>,
  invariants: readonly AggregateInvariant<State>[],
): ValidationIssue[] {
  return invariants
    .filter((invariant) => !invariant.check(state))
    .map(({ path = [], message }) => ({ path, code: "custom_invariant", message }));
}

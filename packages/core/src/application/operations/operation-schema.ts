import type { Schema } from "../../schema/t";

/** What callers of an operation see: what goes in, what comes out, and how it can fail. */
export interface OperationSchema<
  TInputSchema extends Schema<unknown> = Schema<unknown>,
  TOutputSchema extends Schema<unknown> = Schema<unknown>,
  TErrors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
> {
  readonly input: TInputSchema;
  readonly output: TOutputSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Readonly<TErrors>;
}

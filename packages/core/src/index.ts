export const VERSION = "0.0.1";

export {
  t,
  type Id,
  type Infer,
  type Schema,
  type ValidationIssue,
  type ValidationResult,
} from "./schema/t";
export type { SchemaDocument, TypeIr } from "./schema/type-ir";
export { value, ValueValidationError } from "./domain/value";
export { event, EventValidationError } from "./domain/event";
export { aggregate, AggregateValidationError } from "./domain/aggregate";
export type { Result } from "./domain/result";

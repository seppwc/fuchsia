import type {
  Infer,
  PlainData,
  Schema,
  ValidationIssue,
  ValidationResult,
} from "../../schema/t";
import type { TypeIr } from "../../schema/type-ir";
import { deepFreeze } from "../freeze";

export class EventValidationError extends Error {
  readonly eventName: string;
  readonly issues: readonly ValidationIssue[];

  constructor(eventName: string, issues: readonly ValidationIssue[]) {
    const summary = issues.map((issue) => issue.message).join("; ");
    super(`Invalid ${eventName} event: ${summary}`);
    this.name = "EventValidationError";
    this.eventName = eventName;
    this.issues = issues;
  }
}

export interface DomainEvent<Name extends string = string, Payload = unknown> {
  readonly type: Name;
  readonly payload: Payload;
}

export interface EventDefinition<Name extends string, T> {
  readonly name: Name;
  readonly schema: Schema<T>;
  create(payload: PlainData<T>): DomainEvent<Name, Readonly<T>>;
  parse(input: unknown): ValidationResult<DomainEvent<Name, Readonly<T>>>;
  toIr(): TypeIr;
}

/** Defines a domain event that aggregates emit and policies subscribe to. */
export function event<const Name extends string, S extends Schema<unknown>>(
  name: Name,
  schema: S,
): EventDefinition<Name, Infer<S>> {
  type Payload = Infer<S>;

  function parse(input: unknown): ValidationResult<DomainEvent<Name, Readonly<Payload>>> {
    const parsed = schema.parse(input) as ValidationResult<Payload>;
    if (!parsed.ok) {
      return parsed;
    }
    return {
      ok: true,
      value: Object.freeze({
        type: name,
        payload: deepFreeze(parsed.value),
      }),
    };
  }

  function create(payload: PlainData<Payload>): DomainEvent<Name, Readonly<Payload>> {
    const result = parse(payload);
    if (!result.ok) {
      throw new EventValidationError(name, result.issues);
    }
    return result.value;
  }

  return {
    name,
    schema: schema as Schema<Payload>,
    create,
    parse,
    toIr(): TypeIr {
      return schema.toIr();
    },
  };
}

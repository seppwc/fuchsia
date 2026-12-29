import { isSchema } from "../schema/t";
import { BUILTIN_ERRORS } from "./outcome";
import { isPort, type PortKind } from "./ports/ports";

const BUILTIN_ERROR_NAMES = new Set<string>(BUILTIN_ERRORS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function assertSchema(
  owner: string,
  field: string,
  schema: unknown,
): void {
  if (!isSchema(schema)) {
    throw new Error(`${owner}() requires a valid ${field} schema.`);
  }
}

export function assertErrors(owner: string, errors: unknown): void {
  if (!isRecord(errors)) {
    throw new Error(`${owner}() requires an errors object.`);
  }
  for (const [errorName, schema] of Object.entries(errors)) {
    if (BUILTIN_ERROR_NAMES.has(errorName)) {
      throw new Error(
        `${owner}() error "${errorName}" is reserved for the framework; use a specific name, such as "orderNotFound".`,
      );
    }
    assertSchema(owner, `errors.${errorName}`, schema);
  }
}

export function assertOperationSchema(owner: string, schema: unknown): void {
  if (!isRecord(schema)) {
    throw new Error(`${owner}() requires a schema object with input, output, and errors.`);
  }
  assertSchema(owner, "input", schema.input);
  assertSchema(owner, "output", schema.output);
  assertErrors(owner, schema.errors);
}

/** `allowed: "read"` rejects write ports and repositories. */
export function assertUses(
  owner: string,
  uses: unknown,
  allowed: PortKind,
): void {
  if (!isRecord(uses)) {
    throw new Error(`${owner}() requires a uses object.`);
  }
  for (const [useName, candidate] of Object.entries(uses)) {
    if (!isPort(candidate)) {
      throw new Error(`${owner}() uses.${useName} must be a port.`);
    }
    if (allowed === "read" && candidate.kind !== "read") {
      throw new Error(
        `${owner}() uses.${useName} must be a readPort (write ports are forbidden).`,
      );
    }
  }
}

export function assertHandler(
  owner: string,
  field: string,
  handler: unknown,
): void {
  if (typeof handler !== "function") {
    throw new Error(`${owner}() requires a ${field}() function.`);
  }
}

export function assertExamples(owner: string, examples: unknown): void {
  if (!Array.isArray(examples) || examples.length === 0) {
    throw new Error(`${owner}() requires at least one example in examples.`);
  }
  for (const example of examples as unknown[]) {
    if (
      !isRecord(example) ||
      typeof example.name !== "string" ||
      example.name.trim() === ""
    ) {
      throw new Error(`${owner}() each example must have a non-empty name.`);
    }
  }
}

const ISO_DATE_LENGTH = "2027-06-01".length;

function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, ISO_DATE_LENGTH) === value;
}

export function assertSunset(owner: string, sunset: unknown): void {
  if (sunset !== undefined && !(typeof sunset === "string" && isCalendarDate(sunset))) {
    throw new Error(`${owner}() requires sunset to be a date such as "2027-06-01".`);
  }
}

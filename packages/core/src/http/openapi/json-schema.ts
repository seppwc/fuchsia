import type { LiteralValue, StringFormat, TypeIr } from "../../schema/type-ir";

/** The parts of JSON Schema 2020-12 that describe the types of `t`. */
export interface JsonSchema {
  readonly type?: "string" | "integer" | "number" | "boolean" | "null" | "object" | "array";
  readonly format?: StringFormat | "date-time";
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly enum?: readonly string[];
  readonly const?: LiteralValue;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: JsonSchema;
  readonly items?: JsonSchema;
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly not?: JsonSchema;
}

/** JSON has no `undefined`, so a value that is always absent matches nothing. */
const NEVER_PRESENT: JsonSchema = { not: {} };

/** Whether a value can be missing from the JSON of the object that has it. */
export function canBeAbsent(type: TypeIr): boolean {
  switch (type.kind) {
    case "optional":
    case "void":
      return true;
    case "nullable":
      return canBeAbsent(type.inner);
    case "union":
      return type.options.some(canBeAbsent);
    default:
      return false;
  }
}

export function objectSchema(fields: Readonly<Record<string, TypeIr>>): JsonSchema {
  const entries = Object.entries(fields);
  const required = entries.filter(([, type]) => !canBeAbsent(type)).map(([name]) => name);
  return {
    type: "object",
    properties: Object.fromEntries(entries.map(([name, type]) => [name, toJsonSchema(type)])),
    ...(required.length > 0 && { required }),
  };
}

/** Describes the JSON of a type. */
export function toJsonSchema(type: TypeIr): JsonSchema {
  switch (type.kind) {
    case "string":
      return {
        type: "string",
        ...(type.min !== undefined && { minLength: type.min }),
        ...(type.max !== undefined && { maxLength: type.max }),
        ...(type.format !== undefined && { format: type.format }),
        ...(type.pattern !== undefined && { pattern: type.pattern }),
      };
    case "id":
      return { type: "string", minLength: 1 };
    case "int":
    case "number":
      return {
        type: type.kind === "int" ? "integer" : "number",
        ...(type.min !== undefined && { minimum: type.min }),
        ...(type.max !== undefined && { maximum: type.max }),
      };
    case "boolean":
      return { type: "boolean" };
    case "date":
      return { type: "string", format: "date-time" };
    case "void":
      return NEVER_PRESENT;
    case "enum":
      return { type: "string", enum: type.values };
    case "literal":
      return { const: type.value };
    case "object":
      return objectSchema(type.fields);
    case "array":
      return { type: "array", items: toJsonSchema(type.element) };
    case "record":
      return { type: "object", additionalProperties: toJsonSchema(type.value) };
    case "union":
      return type.discriminator === undefined
        ? { anyOf: type.options.map(toJsonSchema) }
        : { oneOf: type.options.map(toJsonSchema) };
    case "nullable":
      return { anyOf: [toJsonSchema(type.inner), { type: "null" }] };
    case "optional":
      return toJsonSchema(type.inner);
  }
}

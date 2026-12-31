import type { JsonSchema } from "fuchsiajs/runtime";

const INDENT = "  ";

function describeLimits(schema: JsonSchema): string {
  const { minLength, maxLength, minimum, maximum, format, pattern } = schema;
  const limits = [
    minLength !== undefined && `at least ${minLength} character${minLength === 1 ? "" : "s"}`,
    maxLength !== undefined && `at most ${maxLength} character${maxLength === 1 ? "" : "s"}`,
    minimum !== undefined && `at least ${minimum}`,
    maximum !== undefined && `at most ${maximum}`,
    format !== undefined && format !== "date-time" && format,
    pattern !== undefined && `matches ${pattern}`,
  ].filter((limit) => limit !== false);
  return limits.length === 0 ? "" : `  // ${limits.join(", ")}`;
}

function describeFields({ properties = {}, required = [] }: JsonSchema, indent: string): string {
  const fields = Object.entries(properties).map(([name, field]) => {
    const mark = required.includes(name) ? "" : "?";
    const type = describeSchema(field, indent + INDENT);
    return `${indent}${INDENT}${name}${mark}: ${type}${describeLimits(field)}\n`;
  });
  return fields.length === 0 ? "{}" : `{\n${fields.join("")}${indent}}`;
}

/** Writes a schema like a TypeScript type, with its limits as comments. */
export function describeSchema(schema: JsonSchema, indent = ""): string {
  if (schema.not) {
    return "nothing";
  }
  const options = schema.anyOf ?? schema.oneOf;
  if (options) {
    return options.map((option) => describeSchema(option, indent)).join(" | ");
  }
  if (schema.const !== undefined) {
    return JSON.stringify(schema.const);
  }
  if (schema.enum) {
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  }
  if (schema.type === "array") {
    return `Array<${describeSchema(schema.items ?? {}, indent)}>`;
  }
  if (schema.additionalProperties) {
    return `Record<string, ${describeSchema(schema.additionalProperties, indent)}>`;
  }
  if (schema.type === "object") {
    return describeFields(schema, indent);
  }
  return schema.format === "date-time" ? "date" : (schema.type ?? "unknown");
}

import type { JsonSchema } from "fuchsiajs/runtime";

/** A value to start from, with the fields that are required. It need not be valid. */
export function createSample(schema: JsonSchema, now: Date): unknown {
  const options = schema.anyOf ?? schema.oneOf;
  if (options?.[0]) {
    return createSample(options[0], now);
  }
  if (schema.const !== undefined) {
    return schema.const;
  }
  if (schema.enum) {
    return schema.enum[0];
  }
  switch (schema.type) {
    case "string":
      return schema.format === "date-time" ? now.toISOString() : "";
    case "integer":
    case "number":
      return schema.minimum ?? 0;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object":
      return Object.fromEntries(
        Object.entries(schema.properties ?? {})
          .filter(([name]) => schema.required?.includes(name))
          .map(([name, field]) => [name, createSample(field, now)]),
      );
    default:
      return null;
  }
}

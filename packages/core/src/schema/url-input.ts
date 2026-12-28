import type { TypeIr } from "./type-ir";

const URL_VALUE_KINDS: ReadonlySet<TypeIr["kind"]> = new Set([
  "string",
  "int",
  "number",
  "boolean",
  "date",
  "id",
  "enum",
  "literal",
]);

function fitsInUrl(ir: TypeIr): boolean {
  if (ir.kind === "optional") {
    return fitsInUrl(ir.inner);
  }
  return URL_VALUE_KINDS.has(ir.kind === "array" ? ir.element.kind : ir.kind);
}

/** The names of the fields that cannot be written as `?name=value` without ambiguity. */
export function findFieldsUnfitForUrl(inputIr: TypeIr): readonly string[] {
  if (inputIr.kind !== "object") {
    return ["input"];
  }
  return Object.entries(inputIr.fields)
    .filter(([, fieldIr]) => !fitsInUrl(fieldIr))
    .map(([name]) => name);
}

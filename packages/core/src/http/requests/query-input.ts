import type { TypeIr } from "../../schema/type-ir";

function unwrapIr(ir: TypeIr): TypeIr {
  return ir.kind === "optional" || ir.kind === "nullable" ? unwrapIr(ir.inner) : ir;
}

function coerceQueryScalar(raw: string, fieldIr: TypeIr | undefined): unknown {
  if (!fieldIr) {
    return raw;
  }
  const inner = unwrapIr(fieldIr);
  const type = inner.kind === "literal" ? typeof inner.value : inner.kind;
  if (type === "int" || type === "number") {
    if (raw.trim().length > 0) {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
    return raw;
  }
  if (type === "boolean") {
    if (raw === "true") return true;
    if (raw === "false") return false;
    return raw;
  }
  return raw;
}

export function parseSearchParamsInput(
  searchParams: URLSearchParams,
  inputIr: TypeIr | undefined,
  excludedKeys?: ReadonlySet<string>,
): Record<string, unknown> {
  const fields = inputIr && inputIr.kind === "object" ? inputIr.fields : {};
  const result: Record<string, unknown> = {};
  const seenKeys = new Set<string>();

  for (const key of searchParams.keys()) {
    if (seenKeys.has(key) || excludedKeys?.has(key)) {
      continue;
    }
    seenKeys.add(key);
    const values = searchParams.getAll(key);
    const fieldIr = fields[key];
    const unwrapped = fieldIr ? unwrapIr(fieldIr) : undefined;
    if (unwrapped?.kind === "array") {
      result[key] = values.map((value) => coerceQueryScalar(value, unwrapped.element));
    } else if (values.length > 1) {
      result[key] = values;
    } else {
      result[key] = coerceQueryScalar(values[0] ?? "", fieldIr);
    }
  }

  return result;
}

/** Fills in required arrays that are missing, because a URL cannot show an empty array. */
export function withEmptyArrays(
  input: Record<string, unknown>,
  inputIr: TypeIr,
): Record<string, unknown> {
  const fields = inputIr.kind === "object" ? inputIr.fields : {};
  const arrayNames = Object.keys(fields).filter((name) => fields[name]?.kind === "array");
  return { ...Object.fromEntries(arrayNames.map((name) => [name, []])), ...input };
}

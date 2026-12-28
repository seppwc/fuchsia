export const SCHEMA_DOCUMENT_VERSION = 1 as const;

export type StringFormat = "email" | "uuid";

export type LiteralValue = string | number | boolean;

export type TypeIr =
  | {
      readonly kind: "string";
      readonly min?: number;
      readonly max?: number;
      readonly format?: StringFormat;
      /** The source of a regular expression, as in JSON Schema. */
      readonly pattern?: string;
    }
  | { readonly kind: "int" | "number"; readonly min?: number; readonly max?: number }
  | { readonly kind: "boolean" }
  | { readonly kind: "date" }
  | { readonly kind: "void" }
  | { readonly kind: "id"; readonly entity: string }
  | { readonly kind: "enum"; readonly values: readonly string[] }
  | { readonly kind: "literal"; readonly value: LiteralValue }
  | { readonly kind: "object"; readonly fields: Readonly<Record<string, TypeIr>> }
  | { readonly kind: "array"; readonly element: TypeIr }
  | { readonly kind: "record"; readonly value: TypeIr }
  | {
      readonly kind: "union";
      readonly options: readonly TypeIr[];
      /** The field that tells the options apart, if they are declared that way. */
      readonly discriminator?: string;
    }
  | { readonly kind: "nullable"; readonly inner: TypeIr }
  | { readonly kind: "optional"; readonly inner: TypeIr };

/** The HTTP method that calls an operation. */
export type OperationMethod = "GET" | "POST";

export interface OperationSchemaEntry {
  readonly context: string;
  readonly name: string;
  readonly kind: "command" | "query";
  readonly method: OperationMethod;
  readonly input: TypeIr;
  readonly output: TypeIr;
  readonly errors?: Readonly<Record<string, TypeIr>>;
  /** The day on which the operation is planned to be removed. */
  readonly sunset?: string;
}

export interface SchemaDocument {
  readonly version: typeof SCHEMA_DOCUMENT_VERSION;
  readonly operations: readonly OperationSchemaEntry[];
}

export interface IrSerializable {
  toIr(): TypeIr;
}

export function toTypeIr(schema: IrSerializable): TypeIr {
  return schema.toIr();
}

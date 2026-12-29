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

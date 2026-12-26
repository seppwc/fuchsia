export type BinaryOperator =
  | "=="
  | "!="
  | "==="
  | "!=="
  | "<"
  | "<="
  | ">"
  | ">="
  | "&&"
  | "||";

export type ExprNode =
  | { kind: "literal"; value: string | number | boolean | null | undefined }
  | { kind: "path"; segments: readonly string[]; raw: string }
  | { kind: "unary"; operator: "!"; operand: ExprNode }
  | {
      kind: "binary";
      operator: BinaryOperator;
      left: ExprNode;
      right: ExprNode;
    };

export interface ForDirective {
  readonly itemName: string;
  readonly listExpr: ExprNode;
}

export type TextPart =
  | { kind: "literal"; value: string }
  | { kind: "interpolation"; expr: ExprNode; raw: string };

export interface TemplateAttribute {
  readonly name: string;
  readonly rawValue: string | null;
  readonly parts: readonly TextPart[] | null;
  readonly quote: '"' | "'" | "";
}

export type TemplateNode =
  | { kind: "doctype"; raw: string }
  | { kind: "comment"; raw: string }
  | { kind: "text"; parts: readonly TextPart[] }
  | {
      kind: "element";
      tag: string;
      attributes: readonly TemplateAttribute[];
      selfClosing: boolean;
      voidElement: boolean;
      children: readonly TemplateNode[];
      forDirective?: ForDirective;
      ifDirective?: ExprNode;
    };

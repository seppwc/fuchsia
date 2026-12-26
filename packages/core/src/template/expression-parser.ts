import type { ExprNode, ForDirective } from "./template-ast";
import { TemplateError } from "./template-error";
import { FORBIDDEN_PROPERTY_NAMES } from "./template-security";

type Token =
  | { kind: "ident"; value: string }
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "op"; value: string }
  | { kind: "punct"; value: "." | "(" | ")" };

function tokenizeExpression(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < source.length) {
    const ch = source[index]!;
    if (/\s/.test(ch)) {
      index += 1;
      continue;
    }

    if (ch === "." || ch === "(" || ch === ")") {
      tokens.push({ kind: "punct", value: ch });
      index += 1;
      continue;
    }

    const threeChar = source.slice(index, index + 3);
    if (threeChar === "===" || threeChar === "!==") {
      tokens.push({ kind: "op", value: threeChar });
      index += 3;
      continue;
    }

    const twoChar = source.slice(index, index + 2);
    if (
      twoChar === "==" ||
      twoChar === "!=" ||
      twoChar === "<=" ||
      twoChar === ">=" ||
      twoChar === "&&" ||
      twoChar === "||"
    ) {
      tokens.push({ kind: "op", value: twoChar });
      index += 2;
      continue;
    }

    if (ch === "!" || ch === "<" || ch === ">") {
      tokens.push({ kind: "op", value: ch });
      index += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      index += 1;
      let value = "";
      let closed = false;
      while (index < source.length) {
        const current = source[index]!;
        if (current === "\\") {
          index += 1;
          if (index >= source.length) {
            throw new TemplateError(`Unterminated escape in expression: ${source}`);
          }
          value += source[index]!;
          index += 1;
          continue;
        }
        if (current === quote) {
          closed = true;
          index += 1;
          break;
        }
        value += current;
        index += 1;
      }
      if (!closed) {
        throw new TemplateError(`Unterminated string literal in expression: ${source}`);
      }
      tokens.push({ kind: "string", value });
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const match = /^[0-9]+(?:\.[0-9]+)?/.exec(source.slice(index));
      if (!match) {
        throw new TemplateError(`Invalid number in expression: ${source}`);
      }
      tokens.push({ kind: "number", value: Number(match[0]) });
      index += match[0].length;
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      const match = /^[a-zA-Z_$][a-zA-Z0-9_$]*/.exec(source.slice(index));
      if (!match) {
        throw new TemplateError(`Invalid identifier in expression: ${source}`);
      }
      tokens.push({ kind: "ident", value: match[0] });
      index += match[0].length;
      continue;
    }

    throw new TemplateError(`Unexpected token "${ch}" in template expression: ${source}`);
  }

  return tokens;
}

class ExpressionParser {
  private pos = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly source: string,
  ) {}

  parse(): ExprNode {
    if (this.tokens.length === 0) {
      throw new TemplateError("Empty template expression is not allowed.");
    }
    const node = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new TemplateError(`Unexpected token in template expression: ${this.source}`);
    }
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const token = this.tokens[this.pos];
    if (!token) {
      throw new TemplateError(`Unexpected end of template expression: ${this.source}`);
    }
    this.pos += 1;
    return token;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.peek()?.kind === "op" && this.peek()?.value === "||") {
      this.consume();
      const right = this.parseAnd();
      left = { kind: "binary", operator: "||", left, right };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.peek()?.kind === "op" && this.peek()?.value === "&&") {
      this.consume();
      const right = this.parseEquality();
      left = { kind: "binary", operator: "&&", left, right };
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseRelational();
    while (
      this.peek()?.kind === "op" &&
      (this.peek()?.value === "==" ||
        this.peek()?.value === "!=" ||
        this.peek()?.value === "===" ||
        this.peek()?.value === "!==")
    ) {
      const op = this.consume().value as "==" | "!=" | "===" | "!==";
      const right = this.parseRelational();
      left = { kind: "binary", operator: op, left, right };
    }
    return left;
  }

  private parseRelational(): ExprNode {
    let left = this.parseUnary();
    while (
      this.peek()?.kind === "op" &&
      (this.peek()?.value === "<" ||
        this.peek()?.value === "<=" ||
        this.peek()?.value === ">" ||
        this.peek()?.value === ">=")
    ) {
      const op = this.consume().value as "<" | "<=" | ">" | ">=";
      const right = this.parseUnary();
      left = { kind: "binary", operator: op, left, right };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    if (this.peek()?.kind === "op" && this.peek()?.value === "!") {
      this.consume();
      return { kind: "unary", operator: "!", operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const token = this.consume();

    if (token.kind === "number" || token.kind === "string") {
      return { kind: "literal", value: token.value };
    }

    if (token.kind === "punct" && token.value === "(") {
      const inner = this.parseOr();
      const close = this.consume();
      if (close.kind !== "punct" || close.value !== ")") {
        throw new TemplateError(`Expected ")" in template expression: ${this.source}`);
      }
      return inner;
    }

    if (token.kind === "ident") {
      if (token.value === "true") return { kind: "literal", value: true };
      if (token.value === "false") return { kind: "literal", value: false };
      if (token.value === "null") return { kind: "literal", value: null };
      if (token.value === "undefined") return { kind: "literal", value: undefined };

      const segments: string[] = [assertSafeIdentifier(token.value)];
      while (this.peek()?.kind === "punct" && this.peek()?.value === ".") {
        this.consume();
        const next = this.consume();
        if (next.kind !== "ident") {
          throw new TemplateError(`Expected property name after "." in: ${this.source}`);
        }
        segments.push(assertSafeIdentifier(next.value));
      }
      return { kind: "path", segments, raw: segments.join(".") };
    }

    throw new TemplateError(`Invalid token in template expression: ${this.source}`);
  }
}

function assertSafeIdentifier(name: string): string {
  if (FORBIDDEN_PROPERTY_NAMES.has(name)) {
    throw new TemplateError(`Forbidden property access "${name}" in template expression.`);
  }
  return name;
}

export function parseExpression(source: string): ExprNode {
  const trimmed = source.trim();
  const tokens = tokenizeExpression(trimmed);
  return new ExpressionParser(tokens, trimmed).parse();
}

export function parseForDirective(raw: string): ForDirective {
  const match = /^\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s+in\s+(.+?)\s*$/.exec(raw);
  if (!match) {
    throw new TemplateError(`Invalid for directive "${raw}". Expected "item in list".`);
  }
  const itemName = assertSafeIdentifier(match[1]!);
  const listExpr = parseExpression(match[2]!);
  return { itemName, listExpr };
}

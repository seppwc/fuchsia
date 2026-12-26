export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

export const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

export const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "poster",
  "data",
  "cite",
]);

export const FORBIDDEN_PROPERTY_NAMES = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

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

function parseExpression(source: string): ExprNode {
  const trimmed = source.trim();
  const tokens = tokenizeExpression(trimmed);
  return new ExpressionParser(tokens, trimmed).parse();
}

function parseForDirective(raw: string): ForDirective {
  const match = /^\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s+in\s+(.+?)\s*$/.exec(raw);
  if (!match) {
    throw new TemplateError(`Invalid for directive "${raw}". Expected "item in list".`);
  }
  const itemName = assertSafeIdentifier(match[1]!);
  const listExpr = parseExpression(match[2]!);
  return { itemName, listExpr };
}

function parseTextParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const openIndex = text.indexOf("{{", cursor);
    if (openIndex === -1) {
      if (cursor < text.length) {
        parts.push({ kind: "literal", value: text.slice(cursor) });
      }
      break;
    }

    if (openIndex > cursor) {
      parts.push({ kind: "literal", value: text.slice(cursor, openIndex) });
    }

    const closeIndex = text.indexOf("}}", openIndex + 2);
    if (closeIndex === -1) {
      throw new TemplateError('Unclosed template interpolation "{{".');
    }

    const rawExpr = text.slice(openIndex + 2, closeIndex).trim();
    parts.push({
      kind: "interpolation",
      expr: parseExpression(rawExpr),
      raw: rawExpr,
    });
    cursor = closeIndex + 2;
  }

  return parts;
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);?/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);?/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&colon;/gi, ":");
}

export function isUnsafeUrl(value: string): boolean {
  const decoded = decodeBasicHtmlEntities(value);
  // eslint-disable-next-line no-control-regex
  const normalized = decoded.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html")
  );
}

/** Matches the start of a URL that names its own host. */
const OTHER_SITE_PATTERN = /^\s*(?:https?:)?\/\//i;

function validateAttributeSecurity(
  attrName: string,
  rawValue: string | null,
  parts: readonly TextPart[] | null,
): void {
  const lowerName = attrName.toLowerCase();

  if (lowerName.startsWith("on")) {
    throw new TemplateError(`Unsafe inline event handler attribute "${attrName}" is not allowed.`);
  }

  if (rawValue === null || parts === null) {
    return;
  }

  const hasInterpolation = parts.some((part) => part.kind === "interpolation");
  if (
    hasInterpolation &&
    rawValue.includes("/public/") &&
    !OTHER_SITE_PATTERN.test(rawValue)
  ) {
    throw new TemplateError(
      `Dynamic /public/ path in "${attrName}" is not allowed: "${rawValue}".`,
    );
  }

  if (URL_ATTRIBUTES.has(lowerName)) {
    if (!hasInterpolation && isUnsafeUrl(rawValue)) {
      throw new TemplateError(`Unsafe URL scheme in "${attrName}" is not allowed: "${rawValue}".`);
    }
    const firstLiteral = parts[0];
    if (firstLiteral?.kind === "literal" && isUnsafeUrl(firstLiteral.value)) {
      throw new TemplateError(`Unsafe URL scheme in "${attrName}" is not allowed: "${rawValue}".`);
    }
  }
}

class HtmlTemplateParser {
  private pos = 0;

  constructor(private readonly source: string) {}

  parse(): TemplateNode[] {
    return this.parseChildren(null);
  }

  private parseChildren(closingTag: string | null): TemplateNode[] {
    const nodes: TemplateNode[] = [];

    while (this.pos < this.source.length) {
      if (this.source[this.pos] === "<") {
        if (this.source.startsWith("<!--", this.pos)) {
          const endComment = this.source.indexOf("-->", this.pos + 4);
          if (endComment === -1) {
            throw new TemplateError("Unclosed HTML comment.");
          }
          const raw = this.source.slice(this.pos, endComment + 3);
          this.pos = endComment + 3;
          nodes.push({ kind: "comment", raw });
          continue;
        }

        if (this.source.slice(this.pos, this.pos + 2) === "</") {
          const closeMatch = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/.exec(
            this.source.slice(this.pos),
          );
          if (!closeMatch) {
            throw new TemplateError(`Malformed closing tag at offset ${this.pos}.`);
          }
          const tagName = closeMatch[1]!.toLowerCase();
          if (closingTag === null || tagName !== closingTag) {
            throw new TemplateError(
              `Unexpected closing tag </${closeMatch[1]}>${closingTag ? `, expected </${closingTag}>` : ""}.`,
            );
          }
          this.pos += closeMatch[0].length;
          return nodes;
        }

        if (/^<!doctype\b/i.test(this.source.slice(this.pos))) {
          const endDoctype = this.source.indexOf(">", this.pos);
          if (endDoctype === -1) {
            throw new TemplateError("Unclosed <!doctype> declaration.");
          }
          const raw = this.source.slice(this.pos, endDoctype + 1);
          this.pos = endDoctype + 1;
          nodes.push({ kind: "doctype", raw });
          continue;
        }

        nodes.push(this.parseElement());
        continue;
      }

      const nextTag = this.source.indexOf("<", this.pos);
      const textEnd = nextTag === -1 ? this.source.length : nextTag;
      const rawText = this.source.slice(this.pos, textEnd);
      this.pos = textEnd;
      nodes.push({ kind: "text", parts: parseTextParts(rawText) });
    }

    if (closingTag !== null) {
      throw new TemplateError(`Unclosed HTML element <${closingTag}>.`);
    }

    return nodes;
  }

  private parseElement(): TemplateNode {
    this.pos += 1;
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(this.source.slice(this.pos));
    if (!tagMatch) {
      throw new TemplateError(`Invalid HTML tag at offset ${this.pos}.`);
    }
    const tag = tagMatch[1]!;
    const lowerTag = tag.toLowerCase();
    this.pos += tag.length;

    if (lowerTag === "script") {
      throw new TemplateError("Unsafe <script> tag is not allowed in HTML templates.");
    }

    const attributes: TemplateAttribute[] = [];
    let forDirective: ForDirective | undefined;
    let ifDirective: ExprNode | undefined;
    let selfClosing = false;

    while (this.pos < this.source.length) {
      this.skipWhitespace();

      if (this.source.startsWith("/>", this.pos)) {
        selfClosing = true;
        this.pos += 2;
        break;
      }

      if (this.source[this.pos] === ">") {
        this.pos += 1;
        break;
      }

      const attrMatch = /^([a-zA-Z_:][a-zA-Z0-9_.:-]*)/.exec(
        this.source.slice(this.pos),
      );
      if (!attrMatch) {
        throw new TemplateError(`Invalid attribute in <${tag}> at offset ${this.pos}.`);
      }
      const attrName = attrMatch[1]!;
      this.pos += attrName.length;
      this.skipWhitespace();

      let rawValue: string | null = null;
      let quote: '"' | "'" | "" = "";

      if (this.source[this.pos] === "=") {
        this.pos += 1;
        this.skipWhitespace();
        const ch = this.source[this.pos];
        if (ch === '"' || ch === "'") {
          quote = ch;
          this.pos += 1;
          const endQuote = this.source.indexOf(ch, this.pos);
          if (endQuote === -1) {
            throw new TemplateError(`Unterminated attribute "${attrName}" in <${tag}>.`);
          }
          rawValue = this.source.slice(this.pos, endQuote);
          this.pos = endQuote + 1;
        } else {
          const unquotedMatch = /^([^\s>]+)/.exec(this.source.slice(this.pos));
          if (!unquotedMatch) {
            throw new TemplateError(`Missing value for attribute "${attrName}" in <${tag}>.`);
          }
          rawValue = unquotedMatch[1]!;
          this.pos += rawValue.length;
        }
      }

      if (attrName === "for") {
        if (rawValue === null) {
          throw new TemplateError(`Attribute "for" on <${tag}> requires a value.`);
        }
        forDirective = parseForDirective(rawValue);
        continue;
      }

      if (attrName === "if") {
        if (rawValue === null) {
          throw new TemplateError(`Attribute "if" on <${tag}> requires a value.`);
        }
        ifDirective = parseExpression(rawValue);
        continue;
      }

      const parts = rawValue === null ? null : parseTextParts(rawValue);
      validateAttributeSecurity(attrName, rawValue, parts);
      attributes.push({ name: attrName, rawValue, parts, quote });
    }

    const voidElement = VOID_ELEMENTS.has(lowerTag);
    const children =
      selfClosing || voidElement ? [] : this.parseChildren(lowerTag);

    return {
      kind: "element",
      tag,
      attributes,
      selfClosing,
      voidElement,
      children,
      ...(forDirective ? { forDirective } : {}),
      ...(ifDirective ? { ifDirective } : {}),
    };
  }

  private skipWhitespace(): void {
    while (this.pos < this.source.length && /\s/.test(this.source[this.pos]!)) {
      this.pos += 1;
    }
  }
}

export function parseTemplate(source: string): TemplateNode[] {
  return new HtmlTemplateParser(source).parse();
}

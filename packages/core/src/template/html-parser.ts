import { parseExpression, parseForDirective } from "./expression-parser";
import type {
  ExprNode,
  ForDirective,
  TemplateAttribute,
  TemplateNode,
  TextPart,
} from "./template-ast";
import { TemplateError } from "./template-error";
import { validateAttributeSecurity } from "./template-security";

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

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ContextLayout, SiteLayout } from "fuchsiajs";
import ts from "typescript";
import type { Diagnostic, RuleContext } from "../program";
import { createDiagnostic } from "./ast-helpers";

const MODULE_FILE = /\.[cm]?[jt]sx?$/;
const NO_CHECK_COMMENT = /^\/\/\/?\s*@ts-nocheck\b/i;

/** Whether the rules limit what a file may contain, so that it must be possible to check it. */
function hasLimits(filePath: string, projectRoot: string): boolean {
  return (
    ContextLayout.parseLocation(filePath, projectRoot) !== null ||
    ContextLayout.isSharedFile(filePath, projectRoot) ||
    ContextLayout.isRolesFile(filePath, projectRoot) ||
    SiteLayout.isSiteFile(filePath, projectRoot)
  );
}

function findNoCheckComment({ text }: ts.SourceFile): ts.CommentRange | undefined {
  return ts
    .getLeadingCommentRanges(text, 0)
    ?.find(({ pos, end }) => NO_CHECK_COMMENT.test(text.slice(pos, end)));
}

function checkFile(filePath: string, ruleName: string, ctx: RuleContext): Diagnostic[] {
  const sourceFile = ctx.program.getSourceFile(filePath);
  if (!sourceFile) {
    return [
      {
        file: filePath,
        rule: ruleName,
        message: "This file is not part of the TypeScript project, so it cannot be checked.",
        fix: 'Write it in TypeScript, or set "allowJs", and include it in tsconfig.json, for example with "include": ["src"].',
      },
    ];
  }
  const comment = findNoCheckComment(sourceFile);
  if (!comment) {
    return [];
  }
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(comment.pos);
  return [
    {
      ...createDiagnostic(
        sourceFile,
        sourceFile,
        ruleName,
        "@ts-nocheck hides type errors, and the rules need correct types.",
        "Remove the comment and fix the type errors. Put generated code outside src/contexts/, and import it from an adapter.",
      ),
      line: line + 1,
      column: character + 1,
    },
  ];
}

/** Finds files with limits that TypeScript does not check, which would escape the other rules. */
export function findUncheckedFiles(ruleName: string, ctx: RuleContext): Diagnostic[] {
  const sourceDir = join(ctx.projectRoot, "src");
  if (!existsSync(sourceDir)) {
    return [];
  }
  return readdirSync(sourceDir, { recursive: true, encoding: "utf8" })
    .sort()
    .map((path) => join(sourceDir, path))
    .filter((filePath) => MODULE_FILE.test(filePath) && hasLimits(filePath, ctx.projectRoot))
    .flatMap((filePath) => checkFile(filePath, ruleName, ctx));
}

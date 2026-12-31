import { relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import type ts from "typescript";
import type { CheckRule, RuleContext, Version } from "../program";
import { createDiagnostic, findModuleReferences, resolveImportTarget } from "./ast-helpers";
import { findDependencyLoops, type Dependency } from "./dependency-loops";

const RULE_NAME = "domain-loops";
const FAILS_FROM: Version = "1.0.0";
const DOMAIN_FOLDER = /^src\/contexts\/[^/]+\/domain\/([^/]+)\//;

interface DomainFolder {
  readonly context: string;
  readonly name: string;
}

/** The direct subfolder of `domain/` that a file is in, or `null` for any other file. */
function findDomainFolder(filePath: string, { projectRoot }: RuleContext): DomainFolder | null {
  const location = ContextLayout.parseLocation(filePath, projectRoot);
  const path = relative(projectRoot, filePath).split(sep).join("/");
  const name = DOMAIN_FOLDER.exec(path)?.[1];
  return location && name !== undefined ? { context: location.context, name } : null;
}

/** The first import of each other folder in the same `domain/`, by context. */
function findFolderDependencies(ctx: RuleContext): ReadonlyMap<string, readonly Dependency[]> {
  const byContext = new Map<string, Dependency[]>();

  function addDependencies(sourceFile: ts.SourceFile, from: DomainFolder): void {
    const dependencies = byContext.get(from.context) ?? [];
    byContext.set(from.context, dependencies);
    for (const { node, specifier } of findModuleReferences(sourceFile)) {
      const target = specifier && resolveImportTarget(specifier, sourceFile.fileName, ctx);
      const to = target ? findDomainFolder(target, ctx) : null;
      if (!to || to.context !== from.context || to.name === from.name) {
        continue;
      }
      if (!dependencies.some((known) => known.from === from.name && known.to === to.name)) {
        dependencies.push({ sourceFile, node, from: from.name, to: to.name });
      }
    }
  }

  for (const sourceFile of ctx.sourceFiles) {
    const from = findDomainFolder(sourceFile.fileName, ctx);
    if (from) {
      addDependencies(sourceFile, from);
    }
  }
  return byContext;
}

/** Folders that need each other are one group of concepts, or have something in the wrong place. */
export const domainLoopsRule: CheckRule = (ctx) =>
  [...findFolderDependencies(ctx)].flatMap(([context, dependencies]) =>
    findDependencyLoops(dependencies).map(({ sourceFile, node, path }) => ({
      ...createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Folders in domain/ of "${context}" import each other in a loop: ${path.join(" → ")}.`,
        "Let them depend on each other in one direction: move what both need to one of them or to another folder, or merge them.",
      ),
      failsFrom: FAILS_FROM,
    })),
  );

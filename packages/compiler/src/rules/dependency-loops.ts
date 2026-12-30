import type ts from "typescript";

/** An import that makes one part of a project depend on another. */
export interface Dependency {
  readonly sourceFile: ts.SourceFile;
  readonly node: ts.Node;
  readonly from: string;
  readonly to: string;
}

export interface DependencyLoop extends Dependency {
  /** The parts on the way from `from` back to itself, with both ends. */
  readonly path: readonly string[];
}

/** The shortest way from one part to another, with both ends. */
function findPath(
  start: string,
  end: string,
  dependencies: readonly Dependency[],
): string[] | null {
  const queue = [[start]];
  const seen = new Set([start]);
  for (const path of queue) {
    const last = path[path.length - 1]!;
    if (last === end) {
      return path;
    }
    for (const { from, to } of dependencies) {
      if (from === last && !seen.has(to)) {
        seen.add(to);
        queue.push([...path, to]);
      }
    }
  }
  return null;
}

/** Finds the dependencies that lead back to where they start. */
export function findDependencyLoops(dependencies: readonly Dependency[]): DependencyLoop[] {
  return dependencies.flatMap((dependency) => {
    const wayBack = findPath(dependency.to, dependency.from, dependencies);
    return wayBack ? [{ ...dependency, path: [dependency.from, ...wayBack] }] : [];
  });
}

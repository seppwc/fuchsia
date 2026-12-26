import { AgentsTarget } from "./targets/agents-target";
import { AppTarget } from "./targets/app-target";
import { ContextFileTarget } from "./targets/context-file-target";
import { ContextTarget } from "./targets/context-target";
import type { ScaffoldResult } from "./targets/create-files";
import type { NewTarget } from "./targets/new-target";
import { SCAFFOLD_KINDS } from "./templates/scaffold-templates";

export type { ScaffoldResult } from "./targets/create-files";
export {
  SCAFFOLD_KINDS,
  type ScaffoldKind,
} from "./templates/scaffold-templates";

const NEW_TARGETS: readonly NewTarget[] = [
  new AppTarget(),
  new ContextTarget(),
  ...SCAFFOLD_KINDS.map((kind) => new ContextFileTarget(kind)),
  new AgentsTarget(),
];

/** Runs `fuchsia new <kind> <target>`. */
export function runNewCommand(
  args: readonly string[],
  projectRoot: string,
): ScaffoldResult {
  const [kind, ...targetArgs] = args;
  const target = NEW_TARGETS.find((candidate) => candidate.kind === kind);
  if (!target) {
    const kinds = NEW_TARGETS.map((candidate) => candidate.kind).join(", ");
    throw new Error(
      `Unknown "new" target "${kind ?? ""}". Expected one of: ${kinds}.`,
    );
  }
  return target.create(projectRoot, targetArgs);
}

import { AgentsTarget } from "./targets/agents-target";
import { AppTarget } from "./targets/app-target";
import { ContextFileTarget } from "./targets/context-file-target";
import { ContextTarget } from "./targets/context-target";
import type { ScaffoldResult } from "./targets/create-files";
import type { NewTarget } from "./targets/new-target";
import { PageTarget } from "./targets/page-target";
import { RuleTarget } from "./targets/rule-target";
import { StepTarget } from "./targets/step-target";
import { SCAFFOLD_KINDS } from "./templates/scaffold-templates";

/** Creates the files of new apps, contexts, and definitions. */
export class Scaffolder {
  private readonly targets: readonly NewTarget[] = [
    new AppTarget(),
    new ContextTarget(),
    ...SCAFFOLD_KINDS.map((kind) =>
      kind === "page" ? new PageTarget() : new ContextFileTarget(kind),
    ),
    new StepTarget(),
    new RuleTarget(),
    new AgentsTarget(),
  ];

  constructor(private readonly projectRoot: string) {}

  /** Takes the arguments of `fuchsia new`, such as `"command", "ordering/place-order"`. */
  create(kind: string, ...args: readonly string[]): ScaffoldResult {
    return this.findTarget(kind).create(this.projectRoot, args);
  }

  private findTarget(kind: string): NewTarget {
    const target = this.targets.find((candidate) => candidate.kind === kind);
    if (!target) {
      const kinds = this.targets.map((candidate) => candidate.kind).join(", ");
      throw new Error(
        `Unknown "new" target "${kind}". Expected one of: ${kinds}.`,
      );
    }
    return target;
  }
}

import { join } from "node:path";
import { AGENTS_GUIDE } from "../templates/scaffold-templates";
import { createFiles, type ScaffoldResult } from "./create-files";
import type { NewTarget } from "./new-target";

export class AgentsTarget implements NewTarget {
  readonly kind = "agents";

  create(projectRoot: string): ScaffoldResult {
    return createFiles(projectRoot, [
      { path: join(projectRoot, "AGENTS.md"), content: AGENTS_GUIDE },
    ]);
  }
}

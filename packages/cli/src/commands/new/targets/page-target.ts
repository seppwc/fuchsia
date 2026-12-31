import { join } from "node:path";
import { SiteLayout } from "fuchsiajs/internal";
import { renderScaffold } from "../templates/scaffold-templates";
import { ContextFileTarget } from "./context-file-target";
import { createFiles, type ScaffoldResult } from "./create-files";
import { assertKebabCase, type NewTarget } from "./new-target";

/** A page of a context, or, for a name without one, a page in `src/pages/`. */
export class PageTarget implements NewTarget {
  readonly kind = "page";
  private readonly contextPage = new ContextFileTarget(this.kind);

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const [target, ...rest] = args;
    return target === undefined || rest.length > 0 || target.includes("/")
      ? this.contextPage.create(projectRoot, args)
      : this.createSitePage(projectRoot, target);
  }

  private createSitePage(projectRoot: string, rawName: string): ScaffoldResult {
    const name = assertKebabCase(rawName, "page name");
    const file = SiteLayout.classify(`${name}.page.ts`);
    if (file.kind === "misplaced") {
      throw new Error(`Cannot create "src/pages/${name}.page.ts". ${file.reason}`);
    }
    return createFiles(
      projectRoot,
      renderScaffold(this.kind, name).map(({ path, content }) => ({
        path: join(projectRoot, "src", path),
        content,
      })),
    );
  }
}

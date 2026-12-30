import { join } from "node:path";
import { renderRule } from "../templates/rule-template";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

/** A rule of the team for `fuchsia check`, with its test. */
export class RuleTarget implements NewTarget {
  readonly kind = "rule";

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const target = requireSingleArgument(args, "rule <team>/<name>");
    const [rawTeam = "", rawName = "", ...rest] = target.split("/");
    if (rest.length > 0) {
      throw new Error(`Invalid target "${target}". Expected <team>/<name>.`);
    }
    const team = assertKebabCase(rawTeam, "team name");
    const name = assertKebabCase(rawName, "rule name");
    return createFiles(
      projectRoot,
      renderRule(team, name).map(({ path, content }) => ({
        path: join(projectRoot, path),
        content,
      })),
    );
  }
}

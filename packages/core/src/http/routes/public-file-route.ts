import { readPublicFile } from "../responses/public-files";
import { withRevalidation } from "../responses/revalidation";
import type { Route, RouteMatch } from "./route";

const PUBLIC_PREFIX = "/public/";

export class PublicFileRoute implements Route {
  constructor(private readonly publicDir: string | undefined) {}

  match(method: string, url: URL): RouteMatch | null {
    if (method !== "GET" || !url.pathname.startsWith(PUBLIC_PREFIX)) {
      return null;
    }
    const subpath = url.pathname.slice(PUBLIC_PREFIX.length);
    return {
      name: "public",
      respond: async ({ headers }) =>
        withRevalidation(await readPublicFile(subpath, this.publicDir), headers),
    };
  }
}

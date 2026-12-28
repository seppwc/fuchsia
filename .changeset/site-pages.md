---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Add pages that belong to no context, such as a home page at `/`.

- Put them in `src/pages/`, and pass `pages: new URL("./pages", import.meta.url)` to `app()`. `index.page.ts` is served at `/`, and `about.page.ts` at `/about`.
- `fuchsia new page about` creates one, and `fuchsia new app` starts with a home page.
- `fuchsia check` runs their examples, and lets them import only `src/access/roles.ts` and each other from the project.
- `fuchsia build` puts them in the manifest. It fails if `src/pages/` exists and `app()` does not name it.
- `loadPages()` and `SiteLayout` are exported for custom tooling.

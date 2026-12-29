---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** in a context, only `adapters/` may import packages and modules of Node.js, with the new rule `package-imports`. Before, an operation could import a database client such as `pg`. Use plain JavaScript for a small helper, and put anything else behind a port. Pages may import only their view library, which you name in `app()`: `renderer: { library: "preact", render }`.

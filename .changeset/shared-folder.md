---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Share helpers between contexts with `src/shared/`.

- Every layer of a context, and every page in `src/pages/`, may import it.
- It has the same limits as `domain/`: no I/O, clock, randomness, or packages. From `fuchsiajs`, it may use only `t` and types. Value objects, aggregates, and events stay in a context.
- `ContextLayout.isSharedFile()` tells whether a file belongs to it.
- **Breaking:** if you already have a `src/shared/` with other code, such as a database client, `fuchsia check` rejects that code. Move it to another folder, such as `src/infra/`.

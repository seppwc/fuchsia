---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Define things with their own identity inside an aggregate with `entity(name, schema, methods?)`.

- The schema needs an `id`, which stays the same when a method calls `update()`.
- `OrderLine.list` is a schema for an array of entities, and rejects two with the same `id`.
- `find()`, `replace()`, and `remove()` match entities in an array by `id`.
- `fuchsia new entity <context>/<name>` creates one.

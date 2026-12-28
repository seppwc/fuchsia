---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Create aggregates with a factory.

- `factory(name, { creates, errors, methods })` defines the ways to create one or more aggregates. A method can return a failure, and emit events with the new aggregate.
- `fuchsia check` adds the `use-factory` rule. It reports a command or subscriber that calls `create()` of an aggregate that has a factory.
- It also adds the `single-create` rule. It reports a factory method that creates more than one kind of aggregate.

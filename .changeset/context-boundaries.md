---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

`fuchsia check` closes a way around the boundaries between contexts: an adapter may no longer import a file outside `src/contexts/`, such as `src/bridge.ts`, that imports something from another context. Call the `module()` of that context instead.

Importing the `events.ts` of another context now warns, and fails from version 1.0.0. Add the event to the `events` of its `module()`, and use `Tickets.events.TicketOpened`.

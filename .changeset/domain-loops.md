---
"@onacea/compiler": minor
"@onacea/cli": minor
---

`onacea check` warns about subfolders of a `domain/` that import each other in a loop, such as `domain/orders/` and `domain/pricing/`, with the new rule `domain-loops`. It fails from version 1.0.0. A flat `domain/` is not affected.

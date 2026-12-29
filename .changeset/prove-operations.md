---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Add two rules to `fuchsia check`:

- **Breaking:** `no-rehydrate` rejects `rehydrate()` of an aggregate in the `run()` of a command or subscriber, and in the functions of a saga that can save. It skips the actions of the aggregate, and so the rules in them. Load the aggregate from its repository and call an action.
- `success-example` warns about an operation or page whose examples all expect an error, because `run()` may then never be tried. It fails from version 1.0.0. An operation that only returns failures needs no success.

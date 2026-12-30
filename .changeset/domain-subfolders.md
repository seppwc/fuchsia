---
"@fuchsiajs/cli": minor
---

`fuchsia new` can create an aggregate, entity, factory, strategy, port, or guard in a subfolder of its layer: `fuchsia new aggregate ordering/pricing/discount` creates `domain/pricing/discount.ts` and `ports/pricing/discount-repository.ts`. Coding agents can do the same through `fuchsia mcp`, and their guide now says when and how to split a large `domain/`.

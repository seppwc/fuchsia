---
"@onacea/cli": minor
---

`onacea new` can create an aggregate, entity, factory, strategy, port, or guard in a subfolder of its layer: `onacea new aggregate ordering/pricing/discount` creates `domain/pricing/discount.ts` and `ports/pricing/discount-repository.ts`. Coding agents can do the same through `onacea mcp`, and their guide now says when and how to split a large `domain/`.

---
"fuchsiajs": minor
---

Call aggregate actions on the instance: `order.place()` replaces `Order.place(order)`.

- A successful action changes the instance, so save the instance itself: `save(order)` replaces `save(placed.value)`. A failed action leaves it unchanged.
- Actions return `{ ok: true }` without the aggregate, or the failure.
- Actions cannot be named `state`, `version`, or `then`. Names such as `create` are now allowed.
- In examples, a repository's `get` returns a new copy of the instance in `given`, so examples can share one.

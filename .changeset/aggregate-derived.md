---
"fuchsiajs": minor
---

Answer questions about an aggregate with `derived` functions, such as `order.canBeCancelled()`. They read the state and change nothing. Actions receive them too, as `derived.canBeCancelled()`, so that a rule is written once.

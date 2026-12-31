---
"fuchsiajs": minor
---

Let a value object return a failure instead of throwing, and compare values.

- `Subject.refine(predicate, { error: "emptySubject" })` gives a rule an error, and `Subject.tryCreate(input)` returns it. Reuse it with `Subject.errors.pick("emptySubject")`.
- `Money.equals(left, right)` compares the data of two values.

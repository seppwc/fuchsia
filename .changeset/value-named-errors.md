---
"fuchsiajs": minor
---

Let a value object return a failure instead of throwing, and compare values.

- `Subject.refine(predicate, { error: "emptySubject" })` gives a rule an error, and `Subject.tryCreate(input)` returns it. Reuse it with `Subject.errors.pick("emptySubject")`.
- `price.equals(total)` compares the data of two values. Every value that is an object has it, unless it has a field or a method with that name. A value that contains others compares them with their own `equals()`.

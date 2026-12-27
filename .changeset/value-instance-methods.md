---
"fuchsiajs": minor
---

Call the methods of a value object on the value: `price.add(tax)` replaces `Money.add(price, tax)`.

- The first parameter of a method is now a context, `{ value, create }`. Return `create({ ...value, ... })` for a new, validated value.
- Values that are parsed as part of something else, such as aggregate state or operation input, have their methods too.
- `Infer<typeof Money>` includes the methods. The new `PlainData` type is the same data without them, and is what `create()`, `ok()`, `fail`, and `examples` accept. Port stubs in `given` still need real values, such as `Money.create(...)`.
- Only values with a `t.object()` schema can have methods. A method cannot share its name with a field, or be named `then` or `toJSON`.

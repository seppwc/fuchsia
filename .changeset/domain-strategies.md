---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Define a decision that can be made in several ways with `strategy(name, { input, output, variants })`.

- Call a variant as `ShippingCost.flatRate(input)`, or by name with `ShippingCost.use(name, input)`.
- `ShippingCost.variant` is a schema of the names, for storing which one applies.

---
"@fuchsiajs/compiler": minor
---

`thin-run` warns about an `if` that looks at the fields of an aggregate, such as `if (order.state.status === "shipped")`. The rule belongs in an action, where no caller can forget it. It fails `fuchsia check` from version 1.0.0.

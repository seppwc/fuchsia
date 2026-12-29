---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Let rules warn before they fail. A diagnostic with `failsFrom: "2.0.0"` does not fail `fuchsia check`, which prints it as a warning and still runs the examples. From that version on, it fails.

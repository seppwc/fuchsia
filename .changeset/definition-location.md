---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** `fuchsia check` rejects definitions outside their folder, except in tests, with the new rule `definition-location`. For example, `command()` belongs in `operations/`, `adapter()` in `adapters/`, and `page()` in `pages/` or `src/pages/`. Before, it could pass without holding them to the rules of that folder, or running their examples.

---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** `fuchsia check` rejects operations, pages, subscribers, sagas, and aggregates outside `src/contexts/` and `src/pages/`, except in tests, with the new rule `definition-location`. Before, it could pass without checking them against the layout or running their examples.

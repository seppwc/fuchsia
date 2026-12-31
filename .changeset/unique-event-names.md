---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
---

**Breaking:** Reject two events with the same name. Events are delivered by name, so a subscriber of one also ran for the other, with a payload that it did not expect. `fuchsia check` reports them with the new rule `unique-events`, and an app does not start if its contracts, subscribers, or sagas use both.

---
"fuchsiajs": minor
---

With an outbox, events from an aggregate that a subscriber saves trigger other subscribers. They are stored in the transaction of the subscriber, so a subscriber that fails causes none. Without an outbox, subscribers still do not chain.

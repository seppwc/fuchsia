---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
---

Announce that an operation will be removed.

- `command()` and `query()` accept `sunset: "2027-06-01"`. Responses then have a `Sunset` header, and `/openapi.json` marks the operation as deprecated, with the date.
- `fuchsia rpc-types` marks the operation as `@deprecated`, so editors strike through calls to it.

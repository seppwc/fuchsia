---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** in a context, only `adapters/` may use `fetch`, `WebSocket`, `XMLHttpRequest`, `EventSource`, and `process`, with the new rule `adapter-io`. Before, an operation could call another service directly. Move the request to an adapter, behind a port, and read settings in `src/app.ts` or in an adapter.

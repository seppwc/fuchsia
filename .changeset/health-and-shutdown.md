---
"fuchsiajs": minor
---

Add health checks, and limit how long a shutdown takes.

- The app option `health` serves `/health/live` and `/health/ready`. The second runs checks from the app, and fails once the server is shutting down.
- **Breaking:** `server.close()` no longer waits for open requests and a running subscriber without a limit. After 8 seconds it cuts them off, and tells `onError`. Change that with `close({ timeoutMs })`.
- `close({ drainMs })` keeps answering requests for a while, so that a load balancer can notice first.
- A client that uses its connection again can no longer hold up a shutdown.

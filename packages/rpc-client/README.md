# `@fuchsiajs/rpc-client`

Typed client for the RPC API of a FuchsiaJS app.

```ts
import { createRpcClient } from "@fuchsiajs/rpc-client";
import { api } from "./api.ts"; // fuchsia rpc-types --out api.ts

const client = createRpcClient({ api, baseUrl: "http://127.0.0.1:3000" });
const outcome = await client.billing.issueInvoice({ invoiceId: "inv_1" });
```

- `createRpcClient({ api, baseUrl, headers?, fetch? })` — calls `<context>.<operation>` as `client.<context>.<operation>(input)`
- Pass `{ idempotencyKey }` as the second argument to make a command safe to repeat _(unreleased)_
- An outcome is `{ ok: true, data }` or `{ ok: false, error, data }`, typed for each operation
- `RpcResponseError` — thrown when the response is not an outcome

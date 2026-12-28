# `@fuchsiajs/jwt`

JSON Web Token authentication for FuchsiaJS. It verifies tokens that a service such as Auth0, Clerk, or Amazon Cognito issued, with [`jose`](https://github.com/panva/jose). It does not issue tokens.

> **Unreleased.**

```ts
import { jwtAuthentication } from "@fuchsiajs/jwt";

export const authenticate = jwtAuthentication({
  jwksUrl: "https://id.example.com/.well-known/jwks.json",
  issuer: "https://id.example.com/",
  audience: "https://api.example.com",
  actor: ({ sub, role }) => ({ id: sub, role: role === "staff" ? "staff" : "customer" }),
});
```

Pass `authenticate` to `app()`. It reads the token from the `Authorization: Bearer` header.

| Option | Description |
| --- | --- |
| `jwksUrl` | Where the issuer publishes its public keys. They are fetched when needed, and cached |
| `secret` | Instead of `jwksUrl`: a secret of at least 32 bytes that you share with the issuer, for `HS256` |
| `issuer` | The exact `iss` claim, including a `/` at the end if there is one |
| `audience` | The `aud` claim, or a list of which one must match. `null` turns the check off |
| `actor` | Turns the verified claims into an actor, or returns `null` to refuse the token. It can be async |

- **A token must have `sub` and `exp`**, as well as a valid signature, issuer, and audience. Otherwise there is no actor: operations that are not public respond `401`, and public ones still run.
- **Check the audience.** Without it, your app accepts tokens that the issuer made for other apps. Some issuers leave `aud` out, such as Amazon Cognito in access tokens. Pass `null` for those, and check the claim they use instead, such as `client_id`, in `actor`.
- **If the keys cannot be fetched**, requests with a token respond `500`, and `onError` receives the reason. That way, an outage does not look like everyone being signed out.
- **A token is valid until it expires**, even if the user signs out or loses a role. Let the issuer make them short-lived, or look the user up in `actor`.

This package has only ES modules.

See [Authentication](../../apps/docs/pages/docs/core/server.mdx#authentication).

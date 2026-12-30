# `@fuchsiajs/jwt`

JSON Web Token authentication for FuchsiaJS. It verifies tokens that a service such as Auth0, Clerk, or Amazon Cognito issued, with [`jose`](https://github.com/panva/jose). It does not issue tokens.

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

**Check the audience.** Without it, your app accepts tokens that the issuer made for other apps.

[Authentication](../../apps/docs/pages/docs/security/authentication.mdx#json-web-tokens) describes every option, and what happens when a token is not valid or the keys cannot be fetched.

This package has only ES modules.

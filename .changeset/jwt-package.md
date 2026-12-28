---
"@fuchsiajs/jwt": minor
---

Add `@fuchsiajs/jwt`. `jwtAuthentication()` finds the actor of a request in a JSON Web Token, for `app({ authenticate })`. It verifies the signature with the public keys of the issuer or a shared secret, and checks the issuer, audience, and expiry.

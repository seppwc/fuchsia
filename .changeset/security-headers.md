---
"fuchsiajs": minor
---

Send security headers, and accept several session secrets.

- **Breaking:** every response has a content security policy and `x-content-type-options: nosniff`. Browsers only load scripts, styles, images, and data from the app itself, so pages that use another site or inline scripts must allow that with the new app option `securityHeaders`.
- `createCookieSession({ secret: ["new", "old"] })` signs with the first secret and accepts all of them, so changing the secret does not sign everyone out.

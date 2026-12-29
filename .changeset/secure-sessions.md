---
"fuchsiajs": minor
---

Make cookie sessions safe by default.

- **Breaking:** `createCookieSession()` sets `secure: true` by default, so browsers only send the cookie over HTTPS. Chrome and Firefox make an exception for `localhost`. Set `secure: false` for Safari in development, or for a site without HTTPS.
- **Breaking:** sessions end a day after signing in by default. Set `maxAgeSeconds` to change that.
- **Breaking:** cookies that were signed without an expiry are no longer accepted, so those visitors have to sign in again.
- `maxAgeSeconds` must be a positive integer.

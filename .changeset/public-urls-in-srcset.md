---
"@fuchsiajs/compiler": patch
---

`fuchsia check` finds each `/public/` file in a `srcset` or in the `url()` of a `style`. It read the whole attribute as one path, and so reported files that exist as missing.

# Stability

What you can rely on when you upgrade FuchsiaJS.

> **These promises start with version 1.0.0.** Until then, a minor version such as 0.2.0 may break your app. The changelog marks what does with **Breaking**.

All packages are released together and have the same version. Upgrade them together. Versions follow [semantic versioning](https://semver.org):

| Version | Example | What it may contain |
| --- | --- | --- |
| Patch | 1.0.1 | Bug fixes |
| Minor | 1.1.0 | New features and deprecations |
| Major | 2.0.0 | Breaking changes, with instructions for each |

## What a minor version may change

| Part | May happen in a minor version | Needs a major version |
| --- | --- | --- |
| [Exports](#exports) | New exports and optional options | Removing, renaming, or changing what is documented |
| [`fuchsia check`](#fuchsia-check) | New rules that warn | New rules that fail the check, and renaming a rule |
| [RPC and OpenAPI](#rpc-and-openapi) | New fields | Removing a field, or changing what it means |
| [Database tables](#database-tables) | Additions, with the SQL for them | Anything that the previous version cannot work with |
| Node.js and TypeScript | Support for new versions | Dropping a version |

### Exports

This covers everything that the documentation or the README of a package describes, including types and command-line options. Something that is exported but not described may change at any time. So may everything in `fuchsiajs/internal`, which is only for `@fuchsiajs/compiler` and `@fuchsiajs/cli`.

Some of them pass on a part of another package. That part changes with the other package, also in a minor or patch version. In a [rule of your team](./apps/docs/pages/docs/tools/team-rules.mdx), these are the `program`, `checker`, `compilerOptions`, `sourceFiles`, and every `node`, which come from TypeScript. Functions such as `findImports()`, and passing a `node` to `report()`, are covered.

Some interfaces are for you to implement, such as `OutboxStore` or `IdempotencyStore`. They get new methods only as optional ones.

### `fuchsia check`

A project that passes keeps passing until the next major version. A new or stricter rule only warns at first, and says from which version it will fail. The names of rules, and the shape of the `--json` output, change only in a major version. The text of messages can always change.

### RPC and OpenAPI

This covers the URLs, methods, status codes, and JSON of [operations](./apps/docs/pages/docs/building-blocks/operations.mdx#results-over-http), and the document that [`/openapi.json`](./apps/docs/pages/docs/http/openapi.mdx) serves. Ignore fields that you do not know, because new ones may appear.

How to change your own operations without breaking clients is described in [Changing an operation](./apps/docs/pages/docs/building-blocks/operations.mdx#changing-an-operation).

### Database tables

This covers the tables of `@fuchsiajs/postgres` and the collections of `@fuchsiajs/mongo`. If a version changes them:

- The package contains the SQL that upgrades the tables of the version before. The changelog tells you to run it.
- Both the old and the new version of FuchsiaJS work with the upgraded tables. So upgrade the tables first, and then deploy the app, without stopping it.

The packages never change your tables by themselves.

## Deprecated features

Something is deprecated before it is removed:

1. A minor version marks it with `@deprecated`, so that editors strike it through, and the changelog names the replacement.
2. It keeps working for at least 6 months, and until the next major version.
3. A major version removes it.

## Exceptions

- **Bugs:** a fix may change behavior that contradicts the documentation.
- **Security:** if a problem cannot be fixed otherwise, a minor or patch version may break something. The changelog then says what, and why.

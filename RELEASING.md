# Releasing

Use `pnpm release:tag` to bump package versions, update `CHANGELOG.md`, and push a release tag.

## Prerequisites

- Switch to the `main` branch.
- Pull the latest changes from `origin/main`.
- Ensure the working tree has no uncommitted changes.

## Release Steps

1. Preview the release with `--dry-run`:

```bash
pnpm release:tag patch --dry-run
```

2. Run the release script with a bump type (`patch`, `minor`, `major`) or an explicit version:

```bash
pnpm release:tag patch
```

The packages are already set to `0.1.0` for the first release, so pass that version explicitly. `patch` or `minor` would skip it:

```bash
pnpm release:tag 0.1.0
```

The script performs these actions in order:

- Bumps `"version"` in `packages/core`, `packages/compiler`, `packages/cli`, `packages/rpc-client`, `packages/postgres`, `packages/mongo`, `packages/lambda`, `packages/cloud-function`, `packages/jwt`, `packages/opentelemetry`, `packages/swagger`, `packages/explorer`, and `packages/typescript-plugin`, and the matching version constant in the source of the first three.
- Adds the text of every changeset in `.changeset/` to `CHANGELOG.md`, with breaking changes first, and deletes the changesets.
- Creates commit `chore(release): v<version>`.
- Creates tag `v<version>`.
- Pushes `main` and `v<version>` to `origin`.

## CI Publish

Pushing a `v*` tag triggers the `Publish to npm` job in `.github/workflows/ci.yml` once CI publishing is enabled. After CI checks pass, the job runs `pnpm build`, runs `changeset publish`, and creates the GitHub Release.

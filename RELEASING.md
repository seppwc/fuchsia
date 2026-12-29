# Releasing

Releases run in GitHub Actions, from the [Release workflow](https://github.com/seppwc/fuchsia/actions/workflows/release.yml). Only the owner of the repository can run it.

## Set Up Once

**Do this before the first release.** GitHub creates a missing environment without any protection, so the workflow would not ask for approval.

In **Settings > Environments**, create an environment named `release`:

- Add yourself under **Required reviewers**, and leave **Prevent self-review** off.
- Under **Deployment branches and tags**, choose **Selected branches and tags**, and add only the branch `main`.

The workflow pushes a commit to `main`. If you protect that branch, let GitHub Actions bypass the rule.

## Release Steps

1. Open the [Release workflow](https://github.com/seppwc/fuchsia/actions/workflows/release.yml) and choose **Run workflow** on `main`. Enter `patch`, `minor`, `major`, or an exact version, and leave **dry-run** on.
2. Read the changelog section in the summary of the run.
3. Run it again with **dry-run** off. It builds, tests, and lints first.
4. Approve **Bump versions and tag**.
5. Approve **Publish to npm**.

The packages are already set to `0.1.0` for the first release, so enter that version explicitly. `patch` or `minor` would skip it. The first release also needs [a change to the docs](#first-release-of-fuchsiajs) and [another step](#first-release-of-a-package).

`pnpm release:tag patch --dry-run` shows the same preview locally, on an up-to-date `main` without uncommitted changes. Do not run it without `--dry-run`: it would push a tag, but publish nothing.

## What the Workflow Does

**Bump versions and tag** runs `scripts/release-tag.mjs`, which:

- Bumps `"version"` in `packages/core`, `packages/compiler`, `packages/cli`, `packages/rpc-client`, and `packages/postgres`, and the matching version constant in the `src/index.ts` of the first three.
- Prepends a grouped release section to `CHANGELOG.md` from commits since the previous `v*` tag.
- Creates commit `chore(release): v<version>`.
- Creates tag `v<version>`.
- Pushes `main` and `v<version>` to `origin`.

It stops if `main` has changed since the run started, because the new commits were not tested. Start a new run.

**Publish to npm** checks out the tag, runs `pnpm build` and `changeset publish`, and creates the GitHub Release. If it fails, choose **Re-run failed jobs**. Packages that were already published are skipped.

## First Release of FuchsiaJS

Before you run the workflow for `0.1.0`, merge a pull request that removes the notice that FuchsiaJS is unreleased:

- The line at the top of `README.md`.
- `banner` in `apps/docs/theme.config.tsx`.
- The styles for `.nextra-banner-container` and `--nextra-banner-height` in `apps/docs/styles.css` and `apps/docs/components/landing.module.css`.

## First Release of a Package

The workflow publishes with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no npm token to store. npm can only set that up for a package that exists, so publish the first version of a new package yourself.

When the workflow waits for you to approve **Publish to npm**, do this first:

```bash
git fetch --tags
git checkout v0.1.0
pnpm install --frozen-lockfile
npm login
pnpm release
```

Then approve the job. It finds nothing left to publish, and creates the GitHub Release.

Before the next release, add a trusted publisher in the settings of each package on npm:

| Field | Value |
| --- | --- |
| Organization or user | `seppwc` |
| Repository | `fuchsia` |
| Workflow filename | `release.yml` |
| Environment name | `release` |
| Allowed actions | `npm publish` |

Without `npm publish`, npm only lets the workflow stage a release, and **Publish to npm** fails.

Do this shortly before you release. npm removes a new trusted publisher that is not used within 2 days.

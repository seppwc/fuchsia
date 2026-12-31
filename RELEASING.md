# Releasing

The **Release** workflow bumps the versions, updates `CHANGELOG.md`, and pushes a tag. The tag makes the **CI** workflow publish the packages to npm.

Before the first release, follow [Set up releases](#set-up-releases).

## Release

1. On GitHub, open **Actions > Release > Run workflow**, and keep the branch on `main`. Only the owner of the repository can run it.
2. Choose the bump, or enter an exact `version`. Leave `dry_run` on.
3. Read the next version and its changelog in the summary of the run. Nothing has changed yet.
4. Run it again with `dry_run` off.
5. Follow the **CI** run of the new tag, and approve **Publish to npm** when it asks. If publishing fails, run the failed job again: it skips what is on npm already.

The packages are already set to `0.1.0` for the first release, so enter `0.1.0` as the `version`. A bump would skip it.

The workflow runs `scripts/release-tag.mjs`, which performs these actions in order:

- Bumps `"version"` in `packages/core`, `packages/compiler`, `packages/cli`, `packages/rpc-client`, `packages/postgres`, `packages/mongo`, `packages/lambda`, `packages/cloud-function`, `packages/jwt`, `packages/opentelemetry`, `packages/swagger`, `packages/explorer`, and `packages/typescript-plugin`, and the matching version constant in the source of the first three.
- Prepends a grouped release section to `CHANGELOG.md` from commits since the previous `v*` tag.
- Creates commit `chore(release): v<version>`.
- Creates tag `v<version>`.
- Pushes `main` and `v<version>` to `origin`.

## CI Publish

Pushing a `v*` tag triggers the `Publish to npm` job in `.github/workflows/ci.yml`. After the CI checks pass, the job runs `pnpm build`, runs `changeset publish`, and creates the GitHub Release.

## Release from your computer

The same script runs locally. It needs an up-to-date `main` without uncommitted changes:

```bash
pnpm release:tag patch --dry-run
pnpm release:tag patch
```

## Set up releases

This is needed once.

### On GitHub

1. In **Settings > Environments**, create `release` and `release-tag`. Limit `release` to tags that match `v*`, and `release-tag` to the `main` branch. GitHub creates a missing environment without any protection.
2. In `release`, add yourself under **Required reviewers**, and leave **Prevent self-review** off. Publishing then waits for your approval.
3. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for only this repository, with read and write access to **Contents**.
4. Add it to the `release-tag` environment as the secret `RELEASE_TOKEN`. The default token cannot be used, because a tag that it pushes does not start the **CI** workflow.

If a rule protects `main`, the owner of the token must be allowed to bypass it.

### On npm

Packages are published with [trusted publishing](https://docs.npmjs.com/trusted-publishers), without a token. npm can only set it up for packages that exist, so publish an empty version of the new ones first. This needs an account that owns the `@fuchsiajs` scope and has two-factor authentication, and npm 11.15 or later.

Run these commands in Bash, from the root of the repository, after `npm login`. npm can skip two-factor authentication for 5 minutes after the first time.

1. List the packages:

   ```bash
   names=$(pnpm --recursive --filter './packages/*' exec node -p 'const { name, private: isPrivate } = require("./package.json"); isPrivate ? "" : name')
   ```

2. Publish an empty version of each package that is not on npm:

   ```bash
   for name in $names; do
     npm view "$name" version >/dev/null 2>&1 && continue
     dir=$(mktemp -d)
     echo "{\"name\":\"$name\",\"version\":\"0.0.0-stage\",\"license\":\"MIT\"}" > "$dir/package.json"
     npm publish "$dir" --access public --tag latest
   done
   ```

3. Let the **CI** workflow publish them:

   ```bash
   for name in $names; do
     npm trust github "$name" --repo seppwc/fuchsia --file ci.yml --env release --allow-publish --yes
     sleep 2
   done
   ```

**Release within 2 days of the last step.** npm removes a trusted publisher that has not published anything by then.

### After the first release

Once `0.1.0` is on npm, open a pull request that removes the notices that FuchsiaJS is unreleased:

- The line at the top of `README.md`.
- `banner` in `apps/docs/theme.config.tsx`.
- The styles for `.nextra-banner-container` and `--nextra-banner-height` in `apps/docs/styles.css` and `apps/docs/components/landing.module.css`.
- The sentence about npm under "Try a finished app" in `apps/docs/components/landing.tsx`.
- The part about the time until the first release under "Documentation Upkeep" in `AGENTS.md`.

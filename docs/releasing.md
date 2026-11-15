# Releasing the CLI

`@rt-buddy/cli` (the `rtb` command) is published to npm from GitHub Actions with [Changesets](https://changesets.dev) and [npm trusted publishing](https://docs.npmjs.com/trusted-publishers). There is no npm token: npm trusts the `release.yml` workflow in this repository, running in the `npm` environment. The app, the website and `@rt-buddy/core` are private and are not published.

## Day to day

1. In a pull request that changes something `rtb` users will notice, run `pnpm changeset`. Pick `@rt-buddy/cli` and a bump (patch for fixes, minor for new features; it's 0.x, so breaking changes are minor too until 1.0). Write a line or two for the changelog in plain words, and commit the file it adds in `.changeset/`. A change to `@rt-buddy/core` that shows up in the CLI counts too: it is bundled into `rtb`.
2. When that pull request is merged, the **Release** workflow opens (or updates) a pull request called **Version Packages**. It bumps `apps/cli/package.json` and writes `apps/cli/CHANGELOG.md`, with links to each pull request and its author.
3. Before you release, re-check every value and link in `packages/core/rules/` against the official RTB pages and set `reviewedAt` (see the README). Then merge **Version Packages**. The workflow then builds and packs the CLI, publishes it to npm, pushes a `@rt-buddy/cli@<version>` tag and creates a GitHub release with the changelog entry.

Changes that don't affect `rtb` users (tests, CI, docs, the app) don't need a changeset.

### How the workflow is split

| Job | Runs when | Can |
|---|---|---|
| `select` | every push to `main` | read the repo; decides `version`, `publish` or `none` |
| `version` | changesets are pending | push the `changeset-release/main` branch and open the pull request |
| `pack` | a version on `main` isn't on npm yet | read the repo; builds, checks `rtb --version`, packs the tarball |
| `publish` | after `pack` | mint an npm OIDC token (`id-token: write`), push tags, create releases |

Only `publish` can publish, and it runs no build: it uploads the tarball `pack` made. No job uses the Actions cache. Actions are pinned to commit SHAs (Renovate keeps them current).

## One-time setup (repository owner)

npm can only set up trusted publishing for a package that already exists, so the very first version is published by hand.

1. **npm scope.** The package is `@rt-buddy/cli`, so it needs an npm organization called `rt-buddy` that your account owns. Create it at [npmjs.com/org/create](https://www.npmjs.com/org/create) (free for public packages). If the name is taken, rename the package in `apps/cli/package.json` (and in this file, `release.yml` and `apps/cli/README.md`).
2. **GitHub.** In the repository settings under *Actions → General*, turn on **Allow GitHub Actions to create and approve pull requests**, so the workflow can open **Version Packages**.
3. **Merge the pull request that added this setup.** Its changeset makes the Release workflow open **Version Packages** for 0.2.0. Leave that pull request open for now.
4. **Publish 0.1.0 by hand** from an up-to-date `main`:

   ```bash
   git switch main && git pull
   ```

   ```bash
   pnpm install
   ```

   ```bash
   cd apps/cli && npm login && pnpm publish --access public
   ```

   `pnpm publish` builds the CLI first (the `prepack` script) and replaces the `workspace:` versions; npm asks for your 2FA code.
5. **Add the trusted publisher** on [npmjs.com](https://www.npmjs.com/package/@rt-buddy/cli/access) under the package's *Settings → Trusted publishing → GitHub Actions*:

   | Field | Value |
   |---|---|
   | Organization or user | `loganvolkers` |
   | Repository | `rt-buddy` |
   | Workflow filename | `release.yml` |
   | Environment name | `npm` |

   Or from the command line (npm 11.15 or newer, 2FA on):

   ```bash
   npm trust github @rt-buddy/cli --repo loganvolkers/rt-buddy --file release.yml --env npm --allow-publish
   ```

   A new trusted publisher must be used for a successful publish **within 2 days**, or it expires and has to be deleted and added again. So do the next step straight away.
6. **Merge Version Packages.** The Release workflow publishes 0.2.0 with no token. Check the run, the [npm page](https://www.npmjs.com/package/@rt-buddy/cli) and the new GitHub release.
7. **Lock it down.** In the package's *Settings → Publishing access*, choose **Require two-factor authentication and disallow tokens**. Trusted publishing keeps working, and nobody can publish with a stolen token. Revoke any old npm automation tokens you no longer need.

Optional: add required reviewers to the `npm` environment (*Settings → Environments → npm*), so every publish waits for your approval.

## Troubleshooting

- **`E404`, `ENEEDAUTH` or "OIDC token exchange" errors in `publish`.** The trusted publisher doesn't match the run. Check the owner, repository, workflow filename (`release.yml`, not the workflow name) and environment (`npm`), and that the configuration hasn't expired (step 5). Don't set `registry-url` on `actions/setup-node` or `NODE_AUTH_TOKEN` in `release.yml`: with a token present, npm skips trusted publishing.
- **A failed publish.** Fix the cause, then re-run the workflow (or run **Release** from the Actions tab). It only publishes versions that aren't on npm yet, so re-running is safe.
- **Version Packages shows no CI checks.** GitHub doesn't start workflows for pull requests opened with the workflow's own token. The pull request only changes the version and changelog; the code in it already passed CI in its own pull requests. After the merge, CI runs on `main` alongside the release, and the `pack` job checks that the built `rtb` starts and reports the new version.
- **No provenance badge on npm.** npm adds provenance automatically with trusted publishing, but only when the source repository is public. It will appear once this repository is public.
- **`pnpm changeset version` fails locally.** The GitHub changelog format needs a `GITHUB_TOKEN` to look up pull requests. Let the workflow do versioning; locally you only need `pnpm changeset` (to add one) and `pnpm changeset status`.

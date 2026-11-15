# Changesets

This folder holds [Changesets](https://changesets.dev): small Markdown files that say which published package a pull request changes, how big the change is (patch, minor or major), and one or two lines for the changelog.

Only `@rt-buddy/cli` is published, so it is the only package you can pick. The app, the website and `@rt-buddy/core` are private and are not versioned here. `@rt-buddy/core` is bundled into the CLI, so a core change that users of `rtb` will notice needs a changeset for `@rt-buddy/cli`.

Add one with:

```bash
pnpm changeset
```

Write the summary for a tenant reading the changelog, not for a developer: what changed for them, in plain words. Commit the new file with your pull request.

On `main`, the **Release** workflow collects pending changesets into a "Version Packages" pull request that bumps the version and updates `apps/cli/CHANGELOG.md`. Merging that pull request publishes the new version to npm. See [docs/releasing.md](../docs/releasing.md).

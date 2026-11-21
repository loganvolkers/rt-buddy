# Toolbox report (local workaround)

Vendored first-customer shim. Upstream is
[`loganvolkers/toolbox/actions/report`](https://github.com/loganvolkers/toolbox/tree/v0.1.0/actions/report).

## Why this exists

While `loganvolkers/toolbox` is **private**, a workflow in another private repo
cannot resolve:

```yaml
uses: loganvolkers/toolbox/actions/report@v0.1.0
```

GitHub fails with `Unable to resolve action … repository not found` before any
download or build. This local action avoids that `uses:` by living in RTBuddy.

## Behaviour

| `TOOLBOX_GITHUB_TOKEN` | What happens |
|---|---|
| **unset** | Job **skips** (exit 0) with a warning. Portal + baseline in git still apply; run `toolbox report` locally. |
| **set** | Checks out `loganvolkers/toolbox@v0.1.0` with that token, tries Release binaries (`toolbox-version`), falls back to `cargo build`, runs the ratchet. |

Token needs `contents: read` on `loganvolkers/toolbox` (fine-grained PAT or classic
with `repo` if both stay private).

## Production path

When toolbox is public (or Actions can see it), replace the workflow step with:

```yaml
- uses: loganvolkers/toolbox/actions/report@v0.1.0
  with:
    toolbox-version: "0.1.0"
```

and delete this directory.

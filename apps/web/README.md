# `@rt-buddy/web`

Public website for RT Buddy: landing page, download links, and documentation. Built with [Astro](https://astro.build) as a static site for [rtbuddy.ca](https://rtbuddy.ca).

## Commands

From the repository root:

```bash
pnpm --filter @rt-buddy/web dev
pnpm --filter @rt-buddy/web build
pnpm --filter @rt-buddy/web preview
pnpm --filter @rt-buddy/web typecheck
```

Output lands in `apps/web/dist`.

## Hosting

See [docs/hosting.md](../../docs/hosting.md). **Cloudflare Pages** is the recommended host while the GitHub repo is private and the domain already sits on Cloudflare.

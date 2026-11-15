# Hosting the public website (`apps/web`)

The site is a **static Astro build** (`pnpm --filter @rt-buddy/web build` → `apps/web/dist`). It needs no server runtime. Production URL target: **https://rtbuddy.ca** (domain already on Cloudflare).

## Recommendation

**Use Cloudflare Pages.** It is the cheapest convenient fit for this project today.

| Option | Cost for this site | Fits private GitHub repo? | Custom domain `rtbuddy.ca` | Notes |
| --- | --- | --- | --- | --- |
| **Cloudflare Pages** | **$0** (static requests unlimited on free; 500 builds/mo) | **Yes** | **Yes**, same account as the registrar | Preview deploys per branch; `_headers` supported; Astro static needs no adapter |
| GitHub Pages | $0 only if the **repo is public**; private needs a paid GitHub plan | No on GitHub Free | Yes, but DNS is more awkward for apex vs Cloudflare | Soft 100 GB/mo bandwidth; no custom response headers; repo is currently **private** |
| Netlify | Free tier uses deploy/bandwidth **credits**; overage pauses projects | Yes | Yes | Fine, but credit accounting is easier to trip than Cloudflare for a docs site |
| Vercel | Hobby free, but **non-commercial** terms on Hobby | Yes | Yes | Unnecessary for a static MIT project site |

### Why Cloudflare Pages wins here

1. **Domain already lives at Cloudflare** — attaching `rtbuddy.ca` (or `www`) is a dashboard click; TLS is automatic.
2. **Repo can stay private** — Pages builds from a connected GitHub repo without requiring GitHub Pro.
3. **$0 at this scale** — a documentation + download landing page stays well under free build limits.
4. **Static Astro is first-class** — build command and output directory only; no Cloudflare adapter unless we add SSR later.
5. **GitHub Pages is blocked or awkward** while `loganvolkers/rt-buddy` is private on a free plan, and even if the repo goes public, Cloudflare still wins on headers, previews, and DNS convenience.

## Suggested Cloudflare Pages settings

| Setting | Value |
| --- | --- |
| Root directory | repository root (or `apps/web` if you only want that package installed — prefer root for the pnpm workspace) |
| Build command | `pnpm install --frozen-lockfile && pnpm --filter @rt-buddy/web build` |
| Build output directory | `apps/web/dist` |
| Node version | `22` (match the monorepo engines / Astro) |
| Custom domain | `rtbuddy.ca` (and optional `www` → apex redirect) |

`public/_headers` in `apps/web` is picked up by Pages for basic security headers.

## If the repository becomes public later

GitHub Pages remains a workable **$0** backup (Actions → upload `apps/web/dist`), but there is little reason to leave Cloudflare once DNS and Pages are wired. Keep the site static so either host stays interchangeable.

## What this doc does not do

It does not create the Cloudflare Pages project or change DNS. That needs the domain owner's Cloudflare login after this PR merges (or from a connected preview branch).

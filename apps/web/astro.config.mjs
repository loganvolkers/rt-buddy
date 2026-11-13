// @ts-check
import { defineConfig } from 'astro/config';

// Static output so the site can deploy to Cloudflare Pages, GitHub Pages,
// or any plain CDN. site is the production URL for absolute links and sitemap.
export default defineConfig({
  site: 'https://rtbuddy.ca',
  trailingSlash: 'never',
  build: {
    format: 'directory',
  },
});

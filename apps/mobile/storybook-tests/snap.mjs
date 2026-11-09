#!/usr/bin/env node
// Quick visual play-testing: screenshot Storybook stories at phone size, in
// light and dark, and write a contact sheet (storybook-snaps/index.html) to
// compare them side by side.
//
//   pnpm snap                      every story, from a fresh static build
//   pnpm snap case item            only stories whose id contains "case" or "item"
//   pnpm snap --dev                use a running `pnpm storybook` (port 6006): no build, instant
//   pnpm snap --light / --dark     one colour scheme only
//   pnpm snap --width 360          another phone width (default 390)
//
// Unlike the screenshot tests (storybook-tests/stories.spec.ts) nothing is
// compared or failed: this is for looking.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const valueOf = new Set(['--width', '--url'].map((f) => opt(f, null)));
const filters = args.filter((a) => !a.startsWith('--') && !valueOf.has(a)).map((a) => a.toLowerCase());
const width = Number(opt('--width', 390));
const schemes = flag('--light') ? ['light'] : flag('--dark') ? ['dark'] : ['light', 'dark'];
const out = join(app, 'storybook-snaps');

let base = opt('--url', flag('--dev') ? 'http://127.0.0.1:6006' : null);
let server;
if (!base) {
  console.log('Building Storybook…');
  const b = spawnSync('pnpm', ['storybook:build'], { cwd: app, stdio: 'inherit' });
  if (b.status !== 0) process.exit(b.status ?? 1);
  server = spawn('node', ['storybook-tests/serve.mjs', 'storybook-static', '6008'], { cwd: app, stdio: 'ignore' });
  base = 'http://127.0.0.1:6008';
  await new Promise((r) => setTimeout(r, 400));
}

try {
  const index = await (await fetch(`${base}/index.json`)).json();
  const stories = Object.values(index.entries).filter((e) => e.type === 'story' && (filters.length === 0 || filters.some((f) => e.id.includes(f))));
  if (!stories.length) throw new Error(`No stories match: ${filters.join(', ')}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const browser = await chromium.launch();
  for (const colorScheme of schemes) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme, deviceScaleFactor: 2 });
    for (const s of stories) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${base}/iframe.html?id=${s.id}&viewMode=story`);
      await page.waitForSelector('#storybook-root > *', { state: 'attached', timeout: 30_000 });
      await page.waitForFunction(() => !/Opening your vault|Opening case|Loading/.test(document.body.innerText), null, { timeout: 30_000 });
      await page.waitForFunction(() => {
        const r = globalThis.__STORYBOOK_PREVIEW__?.storyRenders?.[0];
        return !r || ['completed', 'finished', 'errored', 'aborted'].includes(r.phase); // play function done
      }, null, { timeout: 30_000 });
      await page.waitForTimeout(400); // let fade-ins settle
      // React Native Web scrolls inside the app, not the page: grow the
      // viewport until the longest scroll view fits, then take one picture.
      const tall = await page.evaluate(() => {
        let extra = 0;
        for (const el of document.querySelectorAll('#storybook-root *')) extra = Math.max(extra, el.scrollHeight - el.clientHeight);
        return extra;
      });
      if (tall > 0) await page.setViewportSize({ width, height: 844 + tall });
      await page.screenshot({ path: join(out, `${colorScheme}-${s.id}.png`) });
      process.stdout.write('.');
    }
  }
  await browser.close();

  const cells = (id) => schemes.map((sc) => `<a href="${sc}-${id}.png"><img src="${sc}-${id}.png" alt="${sc}" loading="lazy"></a>`).join('');
  writeFileSync(
    join(out, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Storybook snaps</title>
<style>body{font:15px system-ui;margin:24px;background:#888}h2{margin:32px 0 8px;color:#fff}div{display:flex;gap:16px;align-items:flex-start}img{width:${width}px;box-shadow:0 2px 12px #0005;border-radius:12px}</style>
${stories.map((s) => `<h2>${s.title} / ${s.name}</h2><div>${cells(s.id)}</div>`).join('\n')}`,
  );
  console.log(`\n${stories.length} stories × ${schemes.length} → ${join(out, 'index.html')}`);
} finally {
  server?.kill();
}

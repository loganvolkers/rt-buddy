// Run axe-core accessibility checks on HTML files in a real browser.
// usage: node a11y-check.mjs <file.html>...   (exit 1 on any violation)
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch();
let failures = 0;
try {
  for (const file of process.argv.slice(2)) {
    for (const scheme of ['light', 'dark']) {
      const page = await browser.newPage({ colorScheme: scheme });
      await page.goto(pathToFileURL(resolve(file)).href);
      await page.addScriptTag({ content: axeSource });
      const result = await page.evaluate(() => globalThis.axe.run(document, { resultTypes: ['violations'] }));
      for (const v of result.violations) {
        failures++;
        console.log(`${file} (${scheme}): ${v.id} [${v.impact}] ${v.help}`);
        for (const n of v.nodes.slice(0, 3)) console.log(`    ${n.target.join(' ')}`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
console.log(failures ? `${failures} accessibility violation(s)` : 'No accessibility violations.');
process.exit(failures ? 1 : 0);

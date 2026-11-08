// Check that every official link in the RTB rules file still resolves.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../packages/core/rules/', import.meta.url).pathname;
let failures = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const rules = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  for (const [name, url] of Object.entries(rules.links ?? {})) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; rt-buddy-link-check)' } });
      const ok = res.status < 400;
      if (!ok) failures++;
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${file} ${name}: ${res.status} ${url}${res.url !== url ? ` -> ${res.url}` : ''}`);
    } catch (e) {
      failures++;
      console.log(`FAIL ${file} ${name}: ${e.message} ${url}`);
    }
  }
}
process.exit(failures ? 1 : 0);

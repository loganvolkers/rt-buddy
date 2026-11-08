// Fail if anything we ship (production dependencies of the app, core and CLI)
// has a licence outside the allow-list. RT Buddy is MIT; copyleft or unknown
// licences need a deliberate decision before they go into a release.
import { execFileSync } from 'node:child_process';

const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0', 'Unlicense', 'CC0-1.0',
  'BlueOak-1.0.0', 'Python-2.0', 'CC-BY-4.0', 'Zlib', 'WTFPL', '(MIT OR Apache-2.0)', '(MIT OR CC0-1.0)',
  '(BSD-2-Clause OR MIT OR Apache-2.0)', '(MIT AND Zlib)', '(MIT OR GPL-3.0-or-later)', 'MIT OR Apache-2.0', 'Apache-2.0 OR MIT',
  '(Apache-2.0 AND MIT)', '(MIT AND BSD-3-Clause)', '(BSD-3-Clause OR GPL-2.0)',
]);

// Allowed, but listed on every run: file-level copyleft. Fine to ship inside an
// MIT app as long as the source of these files stays available (it is, on npm).
const NOTICE = new Set(['MPL-2.0']);

const out = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json', '--recursive'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const byLicense = JSON.parse(out);
let bad = 0;
for (const [license, pkgs] of Object.entries(byLicense)) {
  if (ALLOWED.has(license)) continue;
  if (NOTICE.has(license)) {
    console.log(`::notice::${license}: ${pkgs.map((p) => p.name).join(', ')}`);
    continue;
  }
  for (const p of pkgs) {
    bad++;
    console.log(`::error::${p.name}@${(p.versions ?? [p.version]).join(',')} has licence "${license}"`);
  }
}
const total = Object.values(byLicense).reduce((n, p) => n + p.length, 0);
console.log(bad ? `${bad} of ${total} shipped packages need a licence review.` : `All ${total} shipped packages have allowed licences.`);
process.exit(bad ? 1 : 0);

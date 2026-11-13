// Check that every text and id the emulator flows look for still exists in the app.
//
// The flows in apps/mobile/.maestro find elements by visible text and test ids.
// When a screen's wording or a button label changes, the flow only fails on the
// emulator, about half an hour after a push. This check catches that in a second.
//
// - `id: button-…` / `id: field-…` (a regex, like text) must match a label in apps/mobile/src
//   (ui.tsx makes test ids from labels with slugId) or a literal testID.
// - Text selectors are regular expressions. Each literal piece of one (digits
//   left out, since counts and times vary) must appear in the app's or core's
//   source, in the e2e fixture scripts, or in text the flow types itself.
// - Lines for other apps' screens (system dialogs, the file picker) carry the
//   comment `# selector-check: ignore (<why>)`. Flows whose appId is not
//   ca.rtbuddy are skipped.
//
// usage: node scripts/check-flow-selectors.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const repo = new URL('..', import.meta.url).pathname;
const at = (p) => join(repo, p);

function files(dir, keep) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, keep));
    else if (keep(p)) out.push(p);
  }
  return out;
}

// Same as slugId() in apps/mobile/src/ui.tsx.
const slugId = (label) =>
  label
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// --- What the app can show ---------------------------------------------------
const appSources = files(at('apps/mobile/src'), (p) => /\.tsx?$/.test(p) && !/\.stories\.tsx$/.test(p) && !p.includes('/src/testing/'));
const coreSources = files(at('packages/core/src'), (p) => p.endsWith('.ts'));
const fixtureScripts = files(at('apps/mobile/e2e'), (p) => p.endsWith('.sh'));
const corpusLines = [];
for (const f of [...appSources, ...coreSources, ...fixtureScripts]) corpusLines.push(...readFileSync(f, 'utf8').split('\n'));

const ids = new Set();
const literal = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
for (const f of appSources) {
  for (const m of readFileSync(f, 'utf8').matchAll(literal)) {
    const s = (m[1] ?? m[2] ?? m[3]).split('${')[0];
    if (!s) continue;
    ids.add(s);
    const slug = slugId(s);
    if (slug) ids.add(`button-${slug}`).add(`field-${slug}`);
  }
}

// --- What the flows look for -------------------------------------------------
const flowDir = at('apps/mobile/.maestro');
const flows = files(flowDir, (p) => p.endsWith('.yaml') && !p.endsWith('/config.yaml'));
const selector = /^\s*(?:-\s*)?(tapOn|assertVisible|assertNotVisible|visible|notVisible|element|text|id):\s*(.*)$/;

/** Split `"value" # comment` into its value and comment, keeping a # inside quotes. */
function splitValue(rest) {
  const q = rest[0];
  if (q === '"' || q === "'") {
    const end = rest.indexOf(q, 1);
    return { value: rest.slice(1, end), comment: rest.slice(end + 1) };
  }
  const hash = rest.search(/\s#/);
  return hash < 0 ? { value: rest.trim(), comment: '' } : { value: rest.slice(0, hash).trim(), comment: rest.slice(hash) };
}

/** The literal pieces of a Maestro text regex, without digits. */
function pieces(regex) {
  return regex
    .replace(/\[[^\]]*\]/g, '\uE000') // character classes
    .replace(/\\([^a-zA-Z0-9])/g, (_, c) => `\uE001${c}`) // protect escaped literals
    .split(/\.[*+?]?|[()|?*+^$\uE000]|\\[a-zA-Z]/)
    .map((s) => s.replace(/\uE001/g, ''))
    .flatMap((s) => s.split(/\d+/))
    .map((s) => s.trim())
    .filter((s) => s.replace(/[^\p{L}]/gu, '').length >= 3);
}

const words = (s) => s.match(/\p{L}{3,}/gu) ?? [];
function shown(piece, extra) {
  const lines = [...corpusLines, ...extra];
  if (lines.some((l) => l.includes(piece))) return true;
  // Text built from a template, e.g. `{p.at} — {p.note}` shown as "00:02 — Loud music starts":
  // accept when its words appear in order on one line. Single words must match exactly.
  const w = words(piece);
  return w.length > 1 && lines.some((l) => {
    let from = 0;
    for (const x of w) {
      const i = l.indexOf(x, from);
      if (i < 0) return false;
      from = i + x.length;
    }
    return true;
  });
}

const problems = [];
let checked = 0;
for (const f of flows) {
  const text = readFileSync(f, 'utf8');
  const appId = text.match(/^appId:\s*(\S+)/m)?.[1];
  if (appId !== 'ca.rtbuddy') continue;
  const typed = [...text.matchAll(/inputText:\s*["']?(.*?)["']?\s*$/gm)].map((m) => m[1]);
  text.split('\n').forEach((line, i) => {
    const m = line.match(selector);
    if (!m) return;
    const { value, comment } = splitValue(m[2]);
    if (!value || value.includes('${') || /selector-check:\s*ignore/.test(comment)) return;
    const where = `${relative(repo, f)}:${i + 1}`;
    checked++;
    if (m[1] === 'id') {
      // Ids are regular expressions too, e.g. button-export(-a-draft)?-package.
      const re = (() => {
        try {
          return new RegExp(`^(?:${value})$`);
        } catch {
          return null;
        }
      })();
      const found = ids.has(value) || (re && [...ids].some((x) => re.test(x)));
      if (!value.includes(':') && !found) problems.push(`${where}: no button or field makes the id "${value}"`);
    } else {
      for (const p of pieces(value)) if (!shown(p, typed)) problems.push(`${where}: "${p}" (from "${value}") is not in the app's text`);
    }
  });
}

if (problems.length) {
  console.error(`Flow selectors that no longer match the app (${problems.length}):\n  ${problems.join('\n  ')}`);
  console.error('\nUpdate the flow, or the app text, so they agree. For other apps\' screens add "# selector-check: ignore (<why>)".');
  process.exit(1);
}
console.log(`Flow selectors OK: ${checked} checked in ${flows.length} flow files.`);

// Check RT Buddy's copies of TRAC's template letters against TRAC's website.
//
// For every template whose source is TRAC, this downloads the original .docx
// (source.url) and checks two things:
//
// 1. Our wording is TRAC's. Every piece of our text between {{placeholders}}
//    must appear in TRAC's letter, apart from changes listed in source.changes
//    (KNOWN_CHANGES below holds the exact text of each).
// 2. TRAC has not changed the letter since we copied it. The SHA-256 of the
//    letter's text is kept in source.textSha256; a different hash means TRAC
//    updated it, and someone should read the new version.
//
// Needs network access to tenants.bc.ca. Not part of `pnpm check`; run it
// before a release, or whenever TRAC updates its letters:
//
//   node scripts/check-trac-letters.mjs            check
//   node scripts/check-trac-letters.mjs --update   also record the current hashes
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const LETTERS = new URL('../packages/core/templates/bc-letters.2026-1.json', import.meta.url);
const { unzipSync, strFromU8 } = createRequire(new URL('../packages/core/package.json', import.meta.url))('fflate');

// Our text that is deliberately not TRAC's (each also described in source.changes).
const KNOWN_CHANGES = {
  'trac-repairs-and-maintenance': ['I have attached', 'showing the problem.'],
  'trac-deposit-return': ['This letter serves as a written request for the return of my security deposit and/or pet damage deposit in the amount of'],
};

/** The letter's text, one line per Word paragraph, as TRAC wrote it. */
export function docxText(bytes) {
  const xml = strFromU8(unzipSync(new Uint8Array(bytes), { filter: (f) => f.name === 'word/document.xml' })['word/document.xml']);
  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => decode([...p[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''))).join('\n');
}

/** Compare text without caring about spacing, curly quotes or list markers like (a) and (ii). */
export function normalize(s) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\((?:[a-z]|[ivx]+|\d+)\)\s/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The literal pieces of a template paragraph, between placeholders and section markers. */
export function literalPieces(paragraph) {
  return paragraph
    .split(/\{\{[#/]?[A-Za-z0-9]+\}\}/)
    .map(normalize)
    .filter((p) => p.replace(/[^A-Za-z]/g, '').length >= 3);
}

async function main() {
  const update = process.argv.includes('--update');
  const doc = JSON.parse(readFileSync(LETTERS, 'utf8'));
  const problems = [];
  for (const t of doc.templates.filter((x) => x.source.org === 'trac')) {
    const res = await fetch(t.source.url);
    if (!res.ok) {
      problems.push(`${t.id}: could not download ${t.source.url} (HTTP ${res.status})`);
      continue;
    }
    const text = docxText(await res.arrayBuffer());
    const sha = createHash('sha256').update(text).digest('hex');
    const trac = normalize(text);
    const known = (KNOWN_CHANGES[t.id] ?? []).map(normalize);
    const missing = t.body.flatMap(literalPieces).filter((piece) => !trac.includes(piece) && !known.includes(piece));
    for (const piece of missing) problems.push(`${t.id}: not in TRAC's letter: “${piece}”`);
    if (known.length && !t.source.changes?.length) problems.push(`${t.id}: has known changes but no source.changes`);
    if (t.source.textSha256 && t.source.textSha256 !== sha) problems.push(`${t.id}: TRAC's letter has changed since it was copied. Read ${t.source.url} and update the template (then run with --update).`);
    if (!t.source.textSha256 && !update) problems.push(`${t.id}: no source.textSha256 recorded (run with --update)`);
    if (update) t.source.textSha256 = sha;
    console.log(`${missing.length ? '✗' : '✓'} ${t.id} (${t.source.title})`);
  }
  if (update) writeFileSync(LETTERS, `${JSON.stringify(doc, null, 2)}\n`);
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n${problems.map((p) => `- ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('\nAll TRAC letters match TRAC’s current wording.');
}

if (import.meta.url === `file://${process.argv[1]}`) await main();

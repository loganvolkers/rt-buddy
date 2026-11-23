import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  COMMON_FIELDS,
  MemoryFileSystem,
  addCall,
  addMessage,
  addReminder,
  createCase,
  defaultLetters,
  fieldLabel,
  fillPlaceholders,
  findTemplate,
  importCaseBackup,
  loadCase,
  placeholdersIn,
  renderLetter,
  serviceMethodPhrase,
  serviceMethods,
  unlockCase,
  verifyCase,
  writeCaseBackup,
} from '../src';

const FAST = { N: 2 ** 10, r: 8, p: 1 };
const unlock = { passphrase: 'test passphrase', scrypt: FAST };

/** A value for every field and common placeholder, so a letter has no blanks. */
function allValues(t = defaultLetters.templates[0]!): Record<string, string> {
  const v: Record<string, string> = {};
  for (const k of Object.keys(COMMON_FIELDS)) v[k] = `value-of-${k}`;
  for (const f of t.fields) v[f.key] = `value-of-${f.key}`;
  return v;
}

describe('every letter, fully filled in', () => {
  test.each(defaultLetters.templates.map((t) => [t.id, t] as const))('%s has no blanks, no leftover placeholders and every value in place', (_id, t) => {
    const r = renderLetter(t, allValues(t));
    expect(r.missing).toEqual([]);
    for (const text of [r.letter, r.subject, r.short ?? '']) {
      expect(text).not.toMatch(/\{\{|\}\}/);
      for (const f of t.fields) expect(text).not.toContain(`[${fieldLabel(t, f.key)}]`);
    }
    // Every required field the body uses shows up in the letter.
    for (const k of new Set(t.body.flatMap(placeholdersIn))) expect(r.letter).toContain(`value-of-${k}`);
    expect(r.attribution).not.toBe('');
  });

  test('a formal notice names how and when it is delivered, in words that read as a sentence', () => {
    const t = findTemplate('rtb-final-notice');
    for (const m of serviceMethods('general', { landlordEmailForService: true }).filter((x) => x.allowed)) {
      const r = renderLetter(t, { ...allValues(t), serviceMethod: m.phrase, deliveredOn: 'November 20, 2026' });
      expect(r.letter).toContain(`I am giving you this letter by ${m.phrase} on November 20, 2026.`);
      expect(m.phrase).toMatch(/^[a-z]/);
    }
    expect(serviceMethodPhrase('door')).toBe('attaching it to your door');
    // Not formal delivery: the sentence is left out, and nothing is reported missing for it.
    const plain = renderLetter(t, { ...allValues(t), serviceMethod: '', deliveredOn: '' });
    expect(plain.letter).not.toContain('I am giving you this letter by');
    expect(plain.missing).toEqual([]);
  });
});

describe('fillPlaceholders properties', () => {
  const key = fc.constantFrom('a', 'b', 'name', 'x1');
  const value = fc.string({ maxLength: 40 });
  const template = fc.array(fc.oneof(fc.string({ maxLength: 10 }).map((s) => s.replace(/[{}]/g, '')), key.map((k) => `{{${k}}}`), fc.tuple(key, key).map(([s, k]) => `{{#${s}}}x{{${k}}}y{{/${s}}}`)), { maxLength: 12 }).map((parts) => parts.join(''));

  test('never leaves a placeholder behind, and never expands placeholders inside values', () => {
    fc.assert(
      fc.property(template, fc.dictionary(key, value), (tpl, values) => {
        const out = fillPlaceholders(tpl, values, (k) => `[${k}]`);
        const withoutValues = Object.values(values).reduce((s, v) => (v ? s.split(v.trim()).join('') : s), out);
        expect(withoutValues).not.toMatch(/\{\{[#/]?[A-Za-z0-9]+\}\}/);
      }),
    );
  });

  test('a value that looks like a placeholder or a replacement pattern is inserted literally', () => {
    expect(fillPlaceholders('Dear {{name}},', { name: '{{a}} $& $1' }, () => '?')).toBe('Dear {{a}} $& $1,');
  });

  test('blank or whitespace values count as missing', () => {
    fc.assert(
      fc.property(fc.constantFrom('', ' ', '\n\t'), (blank) => {
        expect(fillPlaceholders('{{#a}}A{{/a}}{{a}}', { a: blank }, () => '_')).toBe('_');
      }),
    );
  });
});

describe('backups', () => {
  test('keep the problem, its stage and reminders, the tenancy details and the correspondence log', async () => {
    const phone = new MemoryFileSystem();
    await createCase(phone, '/cases/c1', { title: 'Heat out', issueType: 'services', issueDetail: 'No heat since Monday', timeZone: 'UTC', tenancy: { tenantName: 'Sam', landlordName: 'Pat', landlordEmailForService: true } }, unlock);
    const secrets = await unlockCase(phone, '/cases/c1', unlock);
    await addMessage(phone, '/cases/c1', { direction: 'to-landlord', channel: 'letter', at: '2026-11-02T17:00:00Z', text: 'Notice', templateId: 'rtb-final-notice', serviceMethod: 'registered-mail' }, secrets);
    await addCall(phone, '/cases/c1', { direction: 'from-landlord', answered: true, at: '2026-11-03T17:00:00Z', notes: 'Said next week' }, secrets);
    await addReminder(phone, '/cases/c1', { due: '2026-11-09T17:00:00Z', label: 'Check in' });
    const shared = new MemoryFileSystem();
    await writeCaseBackup(phone, '/cases/c1', unlock, { fs: shared, path: '/b.zip' }, 'backup pass', { scrypt: FAST });

    const desktop = new MemoryFileSystem();
    const restored = await importCaseBackup(shared.readStream('/b.zip'), desktop, '/restored', 'backup pass', unlock);
    const before = await loadCase(phone, '/cases/c1');
    expect(restored.issue).toEqual(before.issue);
    expect(restored.issue).toMatchObject({ type: 'services', stage: 'final-notice', detail: 'No heat since Monday' });
    expect(restored.items.map((i) => i.correspondence)).toEqual(before.items.map((i) => i.correspondence));
    expect((await unlockCase(desktop, '/restored', unlock)).tenancy).toEqual({ tenantName: 'Sam', landlordName: 'Pat', landlordEmailForService: true });
    expect((await verifyCase(desktop, '/restored')).every((r) => r.ok)).toBe(true);
  });
});

describe('TRAC wording guard', () => {
  /**
   * Fingerprints of the TRAC letter text as checked against tenants.bc.ca by
   * scripts/check-trac-letters.mjs. If one of these fails, the TRAC wording
   * in bc-letters.*.json changed: run that script (it needs network access),
   * list any deliberate change in source.changes, then update the fingerprint.
   */
  const FINGERPRINTS: Record<string, string> = {
    'trac-repairs-and-maintenance': 'fc240a6135686b93',
    'trac-infestation': '1a0509bee55586a5',
    'trac-essential-services': '9b67be63a089b1eb',
    'trac-landlord-entry': '0b2b6784c75cd50f',
    'trac-quiet-enjoyment': '91b7f39c322d63f8',
    'trac-emergency-reimbursement': '00ee6c246ccbfe88',
    'trac-deposit-return': '7c666c7be42ffccd',
  };

  test('TRAC letters are exactly as checked against TRAC, each with a recorded hash of TRAC’s original', () => {
    const trac = defaultLetters.templates.filter((t) => t.source.org === 'trac');
    expect(trac.map((t) => t.id).sort()).toEqual(Object.keys(FINGERPRINTS).sort());
    for (const t of trac) {
      expect({ id: t.id, fp: createHash('sha256').update(JSON.stringify(t.body)).digest('hex').slice(0, 16) }).toEqual({ id: t.id, fp: FINGERPRINTS[t.id] });
      expect(t.source.textSha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  test('the TRAC check script recognises its own inputs', async () => {
    const { literalPieces, normalize } = await import('../../../scripts/check-trac-letters.mjs');
    expect(literalPieces('On {{entryDate}} you entered my rental unit without proper notice.')).toEqual(['you entered my rental unit without proper notice.']);
    expect(normalize('(a) the tenant’s  “unit”\n(ii) x')).toBe('the tenant\'s "unit" x');
  });
});

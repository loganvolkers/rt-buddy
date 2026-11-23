import { describe, expect, test } from 'vitest';
import {
  CORRESPONDENCE_LOG_BASENAME,
  MemoryFileSystem,
  addCall,
  addEvidence,
  addMessage,
  addReminder,
  attestationIsStale,
  completeReminder,
  correspondenceLog,
  createCase,
  daysSinceFirstReport,
  deemedReceivedAt,
  defaultLetters,
  defaultRules,
  dueReminders,
  emergencyCalls,
  exportPackage,
  fillPlaceholders,
  findTemplate,
  letterDate,
  loadCase,
  markCorrespondence,
  openReminders,
  parseLetters,
  prefillValues,
  readText,
  renderLetter,
  serviceMethods,
  setStage,
  startIssue,
  suggestedCheckIn,
  suggestedTemplate,
  templatesFor,
  unlockCase,
  updateTenancy,
  verifyCase,
} from '../src';

const unlock = { passphrase: 'test passphrase', scrypt: { N: 2 ** 10, r: 8, p: 1 } };
const ROOT = '/cases/leak';
const TENANCY = {
  tenantName: 'Sam Tenant',
  tenantAddress: '101-123 Example St, Vancouver, BC V5V 0A0',
  landlordName: 'Pat Landlord',
  landlordAddress: '9 Sample Ave, Vancouver, BC V6V 0B0',
  landlordEmail: 'landlord@example.test',
  emergencyContactName: 'Building manager',
  emergencyContactPhone: '604-555-0100',
};

async function setup(opts: { issueType?: string; tenancy?: typeof TENANCY } = { issueType: 'repair', tenancy: TENANCY }) {
  const fs = new MemoryFileSystem();
  await createCase(fs, ROOT, { title: 'Bathroom sink leaking', issueDetail: 'The bathroom sink leaks under the cabinet.', timeZone: 'UTC', ...opts }, unlock);
  return { fs, secrets: await unlockCase(fs, ROOT, unlock) };
}

describe('letters file', () => {
  test('parses, and every issue type starts with a letter that fits it', () => {
    expect(defaultLetters.templates.length).toBeGreaterThan(10);
    for (const it of defaultLetters.issueTypes) {
      const first = findTemplate(it.first);
      expect(first.issueTypes).toContain(it.id);
      expect(templatesFor(it.id)[0]!.id).toBe(it.first);
    }
  });

  test('TRAC letters are attributed, link to TRAC, and have no blanks left from the Word files', () => {
    const trac = defaultLetters.templates.filter((t) => t.source.org === 'trac');
    expect(trac.map((t) => t.source.title)).toEqual(
      expect.arrayContaining(['Repairs and Maintenance', 'Reimbursement for Emergency Repairs', 'Loss of Quiet Enjoyment', 'Landlord Entry Restricted', 'Return of Security / Pet Damage Deposit']),
    );
    for (const t of trac) {
      expect(t.source.url).toMatch(/^https:\/\/tenants\.bc\.ca\/wp-content\/uploads\/.+\.docx$/);
      for (const p of [...t.body, t.subject]) expect(p).not.toMatch(/\bInsert\b/);
    }
    expect(defaultLetters.sources.trac?.attribution).toMatch(/TRAC/);
  });

  test('rejects placeholders that are not fields, and unknown first templates', () => {
    const bad = structuredClone(defaultLetters);
    bad.templates[0]!.body.push('{{nope}}');
    expect(() => parseLetters(bad)).toThrow(/\{\{nope\}\} is not a field/);
    const bad2 = structuredClone(defaultLetters);
    bad2.issueTypes[0]!.first = 'missing';
    expect(() => parseLetters(bad2)).toThrow(/unknown first template/);
    const bad3 = structuredClone(defaultLetters);
    bad3.templates[0]!.body.push('{{#photos}}open');
    expect(() => parseLetters(bad3)).toThrow(/unbalanced/);
  });
});

describe('filling in letters', () => {
  test('optional sections are dropped when empty; blanks show the field label', () => {
    expect(fillPlaceholders('A{{#x}} and {{x}}{{/x}}.', { x: '' }, (k) => `[${k}]`)).toBe('A.');
    expect(fillPlaceholders('A{{#x}} and {{x}}{{/x}}.', { x: 'B' }, (k) => `[${k}]`)).toBe('A and B.');
    expect(fillPlaceholders('Dear {{name}},', {}, (k) => `[${k}]`)).toBe('Dear [name],');
  });

  test('the TRAC repairs letter keeps TRAC wording and lists what is still missing', () => {
    const t = findTemplate('trac-repairs-and-maintenance');
    const r = renderLetter(t, { tenantName: 'Sam', repairs: 'Leaking sink', completeBy: 'December 1, 2026' });
    expect(r.letter).toContain('This letter serves as a written request for the following repair(s):\n\nLeaking sink');
    expect(r.letter).toContain('Section 32(1) of the Residential Tenancy Act states:');
    expect(r.letter).toContain('I am hopeful that we can resolve the above issue before December 1, 2026.');
    expect(r.letter).toContain("Landlord's Name: [Landlord's name]");
    expect(r.letter).not.toContain('{{');
    expect(r.letter).not.toContain('I have attached'); // optional photos sentence left out
    expect(r.missing).toEqual(expect.arrayContaining(["Landlord's name", 'Your address', "Today's date"]));
    expect(r.missing).not.toContain('Photos you are attaching (optional)');
    expect(r.attribution).toMatch(/TRAC.*Repairs and Maintenance.*tenants\.bc\.ca/);
    expect(r.short).toContain('Leaking sink');
  });

  test('prefills names, the problem and dates from the case', async () => {
    const { fs, secrets } = await setup();
    const now = new Date('2026-11-14T20:00:00Z');
    const t = findTemplate('trac-repairs-and-maintenance');
    const v = prefillValues(t, { manifest: await loadCase(fs, ROOT), tenancy: secrets.tenancy, now });
    expect(v).toMatchObject({ tenantName: 'Sam Tenant', landlordName: 'Pat Landlord', repairs: 'The bathroom sink leaks under the cabinet.', today: 'November 14, 2026', completeBy: 'November 21, 2026' });
    expect(renderLetter(t, v).missing).toEqual([]);
  });
});

describe('tenancy details', () => {
  test('are sealed in secrets, not written to case.json', async () => {
    const { fs, secrets } = await setup();
    expect(secrets.tenancy).toMatchObject({ tenantName: 'Sam Tenant' });
    const m = await loadCase(fs, ROOT);
    expect(m.hasTenancyDetails).toBe(true);
    expect(JSON.stringify(m)).not.toContain('Sam Tenant');
    expect(m.issue).toMatchObject({ type: 'repair', stage: 'capture', detail: 'The bathroom sink leaks under the cabinet.' });
  });

  test('can be changed or cleared', async () => {
    const { fs } = await setup({ issueType: 'repair' } as never);
    expect((await loadCase(fs, ROOT)).hasTenancyDetails).toBeUndefined();
    const s = await updateTenancy(fs, ROOT, unlock, { tenantName: '  Sam  ', landlordEmailForService: true });
    expect(s.tenancy).toEqual({ tenantName: 'Sam', landlordEmailForService: true });
    expect((await loadCase(fs, ROOT)).hasTenancyDetails).toBe(true);
    const cleared = await updateTenancy(fs, ROOT, unlock, { tenantName: ' ' });
    expect(cleared.tenancy).toBeUndefined();
    expect((await loadCase(fs, ROOT)).hasTenancyDetails).toBeUndefined();
  });
});

describe('messages and calls', () => {
  test('a first letter moves the issue to "reported"; a follow-up to "following-up"; dates prefill later letters', async () => {
    const { fs, secrets } = await setup();
    const sent = await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'email', at: '2026-11-01T18:00:00Z', subject: 'Repair request', text: 'This letter serves as a written request…', templateId: 'trac-repairs-and-maintenance', status: 'draft-sent' }, secrets);
    expect(sent).toMatchObject({ kind: 'message', correspondence: { direction: 'to-landlord', channel: 'email', status: 'draft-sent', template: { id: 'trac-repairs-and-maintenance', version: defaultLetters.version } } });
    expect(sent.title).toBe('Repairs and Maintenance (email)');
    expect(sent.description).toBe('Repair request: This letter serves as a written request…');
    expect(sent.significance).toMatch(/in writing on November 1, 2026/);
    expect(attestationIsStale(sent)).toBe(false);
    const text = await readText(fs, `${ROOT}/${sent.original.path}`);
    expect(text).toMatch(/^Email to landlord\nDate: November 1, 2026, 6:00 p\.m\. \(UTC\)\nSubject: Repair request\n\nThis letter serves/);

    let m = await loadCase(fs, ROOT);
    expect(m.issue!.stage).toBe('reported');
    expect(suggestedTemplate(m)!.id).toBe('rtb-follow-up');

    await addMessage(fs, ROOT, { direction: 'from-landlord', channel: 'text', at: '2026-11-03T18:00:00Z', text: 'Will look next week' }, secrets);
    await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'text', at: '2026-11-10T18:00:00Z', text: 'Following up', templateId: 'rtb-follow-up' }, secrets);
    m = await loadCase(fs, ROOT);
    expect(m.issue!.stage).toBe('following-up');
    expect(m.issue!.stageHistory.map((s) => s.stage)).toEqual(['capture', 'reported', 'following-up']);
    expect(suggestedTemplate(m)!.id).toBe('rtb-final-notice');
    expect(correspondenceLog(m).map((i) => i.correspondence!.direction)).toEqual(['to-landlord', 'from-landlord', 'to-landlord']);
    expect(daysSinceFirstReport(m, new Date('2026-11-14T18:00:00Z'))).toBe(13);

    const v = prefillValues(findTemplate('rtb-final-notice'), { manifest: m, now: new Date('2026-11-14T20:00:00Z') });
    expect(v.firstReportOn).toBe('November 1, 2026');
    expect(v.previousMessages).toBe('November 10, 2026');
    expect(prefillValues(findTemplate('rtb-follow-up'), { manifest: m }).status).toBe('the problem has not been resolved.');
    expect((await verifyCase(fs, ROOT)).every((r) => r.ok)).toBe(true);
  });

  test('a stage is never moved back automatically, and resolving clears reminders', async () => {
    const { fs, secrets } = await setup();
    await setStage(fs, ROOT, 'final-notice');
    await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'text', text: 'Another note', templateId: 'rtb-follow-up' }, secrets);
    expect((await loadCase(fs, ROOT)).issue!.stage).toBe('final-notice');
    await addReminder(fs, ROOT, { due: new Date(Date.now() - 1000), label: 'Check in' });
    await setStage(fs, ROOT, 'resolved');
    const m = await loadCase(fs, ROOT);
    expect(openReminders(m)).toEqual([]);
    await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'text', text: 'Thanks', templateId: 'rtb-follow-up' }, secrets);
    expect((await loadCase(fs, ROOT)).issue!.stage).toBe('resolved');
  });

  test('emergency calls are counted and prefill the emergency letters', async () => {
    const { fs, secrets } = await setup({ issueType: 'emergency', tenancy: TENANCY });
    const c1 = await addCall(fs, ROOT, { direction: 'to-landlord', answered: false, emergencyContact: true, at: '2026-11-14T23:05:00Z' }, secrets);
    await addCall(fs, ROOT, { direction: 'to-landlord', answered: false, emergencyContact: true, at: '2026-11-14T23:20:00Z', minutes: 1, notes: 'Voicemail full' }, secrets);
    await addCall(fs, ROOT, { direction: 'from-landlord', answered: true, at: '2026-11-15T17:00:00Z', notes: 'Plumber coming Tuesday' }, secrets);
    expect(c1).toMatchObject({ kind: 'call', title: 'Call to emergency contact (no answer)', correspondence: { channel: 'call', status: 'call-unanswered', emergencyContact: true } });
    expect(c1.description).toBe('No answer, November 14, 2026 at 11:05 p.m.');
    expect(c1.significance).toMatch(/emergency contact.*s\. 33/);
    const m = await loadCase(fs, ROOT);
    expect(emergencyCalls(m)).toHaveLength(2);
    expect(prefillValues(findTemplate('rtb-emergency-message'), { manifest: m }).callTimes).toBe('11:05 p.m. and 11:20 p.m. on November 14, 2026');
    expect(prefillValues(findTemplate('trac-emergency-reimbursement'), { manifest: m })).toMatchObject({ call1Time: '11:05 p.m.', call2Date: 'November 14, 2026' });
    expect(prefillValues(findTemplate('rtb-confirm-conversation'), { manifest: m }).talkedOn).toBe('November 15, 2026 at 5:00 p.m.');
    // A call never moves the stage: only something in writing does.
    expect(m.issue!.stage).toBe('capture');
  });

  test('a shared screenshot can be marked as a message from the landlord', async () => {
    const { fs, secrets } = await setup();
    const shot = await addEvidence(fs, ROOT, { source: (async function* () { yield new Uint8Array([1, 2, 3]); })(), originalName: 'Screenshot_20261114-093012.png' }, secrets);
    const marked = await markCorrespondence(fs, ROOT, shot.id, { direction: 'from-landlord', channel: 'text' });
    expect(marked.correspondence).toMatchObject({ direction: 'from-landlord', counterpart: 'Landlord', status: 'received', at: shot.capturedAt });
    expect(marked.significance).toMatch(/landlord's reply/);
    const proof = await markCorrespondence(fs, ROOT, shot.id, { direction: 'to-landlord', channel: 'email', proofOf: 'ev-x' });
    expect(proof.correspondence!.proofOf).toBe('ev-x');
    expect((await loadCase(fs, ROOT)).issue!.stage).toBe('capture');
    await markCorrespondence(fs, ROOT, shot.seq, { direction: 'to-landlord', channel: 'email' });
    expect((await loadCase(fs, ROOT)).issue!.stage).toBe('reported');
  });

  test('empty messages are refused', async () => {
    const { fs, secrets } = await setup();
    await expect(addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'email', text: '  ' }, secrets)).rejects.toThrow(/empty/);
  });
});

describe('service and reminders', () => {
  test('only the methods the Act allows are offered for the dispute package', () => {
    const general = serviceMethods('general', {});
    const dispute = serviceMethods('disputeApplication', { landlordEmailForService: true });
    const allowed = (list: typeof general) => list.filter((m) => m.allowed).map((m) => m.id);
    expect(allowed(general)).toEqual(['in-person', 'agent', 'registered-mail', 'ordinary-mail', 'mailbox', 'door']);
    expect(general.find((m) => m.id === 'email-for-service')!.reason).toMatch(/RTB-51/);
    expect(allowed(dispute)).toEqual(['in-person', 'agent', 'registered-mail', 'email-for-service']);
    expect(defaultRules.service!.textMessageIsService).toBe(false);
  });

  test('deemed receipt follows RTA s. 90 and Regulation s. 44', () => {
    expect(deemedReceivedAt('registered-mail', '2026-11-02T17:00:00Z')).toBe('2026-11-07T17:00:00.000Z');
    expect(deemedReceivedAt('door', '2026-11-02T17:00:00Z')).toBe('2026-11-05T17:00:00.000Z');
    expect(deemedReceivedAt('email-for-service', '2026-11-02T17:00:00Z')).toBe('2026-11-05T17:00:00.000Z');
    expect(deemedReceivedAt('in-person', '2026-11-02T17:00:00Z')).toBe('2026-11-02T17:00:00.000Z');
    expect(deemedReceivedAt('carrier-pigeon', '2026-11-02T17:00:00Z')).toBeUndefined();
  });

  test('a message delivered by an RTB method records when it is deemed received', async () => {
    const { fs, secrets } = await setup();
    const item = await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'letter', at: '2026-11-02T17:00:00Z', text: 'Notice', templateId: 'rtb-final-notice', serviceMethod: 'registered-mail' }, secrets);
    expect(item.correspondence).toMatchObject({ serviceMethod: 'registered-mail', deemedReceivedAt: '2026-11-07T17:00:00.000Z' });
    expect(await readText(fs, `${ROOT}/${item.original.path}`)).toContain('Delivered by: Registered mail');
    expect((await loadCase(fs, ROOT)).issue!.stage).toBe('final-notice');
  });

  test('reminders: due ones show up, and can be completed', async () => {
    const { fs } = await setup();
    const now = new Date('2026-11-14T20:00:00Z');
    const r1 = await addReminder(fs, ROOT, { due: '2026-11-14T16:00:00Z', label: 'Check in with the landlord' });
    await addReminder(fs, ROOT, { due: '2026-11-20T16:00:00Z', label: 'Later' });
    let m = await loadCase(fs, ROOT);
    expect(dueReminders(m, now).map((r) => r.label)).toEqual(['Check in with the landlord']);
    await completeReminder(fs, ROOT, r1.id);
    m = await loadCase(fs, ROOT);
    expect(dueReminders(m, now)).toEqual([]);
    expect(openReminders(m)).toHaveLength(1);
    await expect(completeReminder(fs, ROOT, 'rm-none')).rejects.toThrow(/No reminder/);
    expect(suggestedCheckIn(m, now)!.toISOString()).toBe('2026-11-21T20:00:00.000Z');
  });

  test('an issue can be started on an older case', async () => {
    const { fs } = await setup({} as never);
    expect((await loadCase(fs, ROOT)).issue).toBeUndefined();
    expect(suggestedTemplate(await loadCase(fs, ROOT))).toBeNull();
    const m = await startIssue(fs, ROOT, 'pests', 'Mice in the kitchen');
    expect(m.issue).toMatchObject({ type: 'pests', detail: 'Mice in the kitchen', stage: 'capture' });
    expect(suggestedTemplate(m)!.id).toBe('trac-infestation');
    expect((await startIssue(fs, ROOT, 'repair')).issue).toMatchObject({ type: 'repair', detail: 'Mice in the kitchen' });
  });
});

describe('evidence package', () => {
  test('includes a correspondence log in date order, with TRAC attribution when a TRAC letter was used', async () => {
    const { fs, secrets } = await setup();
    await addMessage(fs, ROOT, { direction: 'from-landlord', channel: 'text', at: '2026-11-03T18:00:00Z', text: 'Will look next week' }, secrets);
    await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'email', at: '2026-11-01T18:00:00Z', text: 'Please repair the sink', templateId: 'trac-repairs-and-maintenance' }, secrets);
    await addMessage(fs, ROOT, { direction: 'to-landlord', channel: 'letter', at: '2026-11-10T18:00:00Z', text: 'Final notice', templateId: 'rtb-final-notice', serviceMethod: 'door' }, secrets);
    const out = new MemoryFileSystem();
    const res = await exportPackage(fs, ROOT, { outDir: '/out', outFs: out, secrets: { rtbFileNumber: '910001234' }, generatedAt: new Date('2026-11-14T20:00:00Z') });
    expect(res.files).toEqual(expect.arrayContaining([`${CORRESPONDENCE_LOG_BASENAME}.pdf`, `${CORRESPONDENCE_LOG_BASENAME}.html`]));
    const html = await readText(out, `/out/${CORRESPONDENCE_LOG_BASENAME}.html`);
    const order = ['November 1, 2026', 'November 3, 2026', 'November 10, 2026'].map((d) => html.indexOf(d));
    expect(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1]!))).toBe(true);
    expect(html).toContain('Attached to the landlord&#39;s door'.replace('&#39;', "'"));
    expect(html).toContain('deemed received November 13, 2026');
    expect(html).toMatch(/TRAC/);
    expect(await readText(out, '/out/SHA256SUMS')).toContain(`${CORRESPONDENCE_LOG_BASENAME}.pdf`);
    expect(await readText(out, '/out/README.txt')).toContain(CORRESPONDENCE_LOG_BASENAME);
    expect(res.manifest.files.find((f) => f.title.startsWith('Notice'))!.correspondence).toMatchObject({ serviceMethod: 'door', channel: 'letter' });
    // Tenancy details stay out of the package unless the tenant wrote them in a message.
    for (const f of await out.list('/out')) if (f.endsWith('.html') || f.endsWith('.json')) expect(await readText(out, `/out/${f}`)).not.toContain('landlord@example.test');
  });

  test('no log when nothing is correspondence', async () => {
    const { fs, secrets } = await setup();
    await addEvidence(fs, ROOT, { source: (async function* () { yield new Uint8Array([1]); })(), originalName: 'photo.jpg', description: 'x', significance: 'y' }, secrets);
    const out = new MemoryFileSystem();
    const res = await exportPackage(fs, ROOT, { outDir: '/out', outFs: out });
    expect(res.files.some((f) => f.includes('Correspondence'))).toBe(false);
  });

  test('letter dates fall back when a time zone is unknown', () => {
    expect(letterDate('2026-11-14T20:00:00Z', 'Not/AZone')).toMatch(/November 1[45], 2026/);
  });
});

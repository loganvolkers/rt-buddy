import { createHash, randomBytes as nodeRandom } from 'node:crypto';
import { createRequire } from 'node:module';
import { unzipSync } from 'fflate';
import { beforeEach, describe, expect, test } from 'vitest';
import {
  type CaseSecrets,
  DEFAULT_OTS_CONFIG,
  EncryptedFileSystem,
  FakeCalendarNetwork,
  type FileSystemPort,
  MemoryFileSystem,
  type OtsConfig,
  PackageHasErrors,
  addDerivedFile,
  addEvidence,
  addNote,
  attestationIsStale,
  checkPackage,
  createCase,
  defaultRules,
  exportPackage,
  hasErrors,
  itemStampStatus,
  listFilesRecursive,
  loadCase,
  moveEvidence,
  planPackage,
  reattest,
  removeEvidence,
  stampCase,
  unlockCase,
  updateEvidence,
  updateRtbDetails,
  upgradeCase,
  verifyCase,
  zipDirectory,
} from '../src';

const require = createRequire(import.meta.url);
const RefOTS = require('opentimestamps');

const CALS = ['https://cal-a.test', 'https://cal-b.test'];
const otsCfg: OtsConfig = { ...DEFAULT_OTS_CONFIG, calendars: CALS, upgradeWhitelist: CALS };
const unlock = { passphrase: 'test passphrase', scrypt: { N: 2 ** 10, r: 8, p: 1 } };
const ROOT = '/cases/rent-increase';

async function* bytesOf(data: Uint8Array, chunk = 4096) {
  for (let o = 0; o < data.length; o += chunk) yield data.subarray(o, o + chunk);
}

const sha = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

async function setup(fs: FileSystemPort) {
  await createCase(fs, ROOT, { title: 'Rent increase dispute', rtbFileNumber: '910001234', disputeAccessCode: 'SECRET-CODE-77' }, unlock);
  const secrets = await unlockCase(fs, ROOT, unlock);
  return secrets;
}

describe.each([
  ['plain folder', () => new MemoryFileSystem()],
  ['encrypted vault', () => new EncryptedFileSystem(new MemoryFileSystem(), new Uint8Array(nodeRandom(32)), 4096)],
])('case workflow (%s)', (_label, makeFs) => {
  let fs: FileSystemPort;
  let secrets: CaseSecrets;
  let net: FakeCalendarNetwork;
  const photo = new Uint8Array(nodeRandom(50_000));
  const video = new Uint8Array(nodeRandom(30_000));

  beforeEach(async () => {
    fs = makeFs();
    secrets = await setup(fs);
    net = new FakeCalendarNetwork(CALS);
  });

  test('capture → stamp → upgrade → verify → export', async () => {
    const p = await addEvidence(
      fs,
      ROOT,
      { source: bytesOf(photo), originalName: 'IMG_0042.JPG', title: 'Living room carpet stain', description: 'Stain by the window, about 30 cm wide.', significance: 'Was there at move-in; not caused by me.', capturedAt: '2023-02-02T19:00:00Z' },
      secrets,
    );
    expect(p).toMatchObject({ seq: 1, kind: 'photo', original: { sha256: sha(photo), size: photo.length, mediaType: 'image/jpeg' } });
    expect(itemStampStatus(p)).toBe('unstamped');

    const v = await addEvidence(
      fs,
      ROOT,
      { source: bytesOf(video), originalName: 'walkthrough.mp4', title: 'Move-in walkthrough', description: 'Video of every room.', significance: 'Shows condition at move-in.', capturedAt: '2023-02-01T18:00:00Z', keyPoints: [{ at: '00:42', note: 'Carpet stain visible' }] },
      secrets,
    );
    expect(v.seq).toBe(2);
    await addNote(fs, ROOT, { title: 'Phone call with landlord', text: 'Called about the heater. Landlord said they would fix it next week.', significance: 'Shows I reported the problem.' }, secrets);

    // Stamp: offline first, then online.
    net.down.add(CALS[0]!).add(CALS[1]!);
    const offline = await stampCase(fs, ROOT, net.fetch, otsCfg);
    expect(offline.stamped).toBe(0);
    expect(offline.failed).toHaveLength(3);
    net.down.clear();
    const online = await stampCase(fs, ROOT, net.fetch, otsCfg);
    expect(online.stamped).toBe(3);
    let m = await loadCase(fs, ROOT);
    expect(m.items.map(itemStampStatus)).toEqual(['pending', 'pending', 'pending']);

    // Upgrade before and after the "block".
    expect((await upgradeCase(fs, ROOT, net.fetch, otsCfg)).stillPending).toBe(3);
    const height = net.mine();
    expect((await upgradeCase(fs, ROOT, net.fetch, otsCfg)).confirmed).toBe(3);
    m = await loadCase(fs, ROOT);
    expect(m.items.map(itemStampStatus)).toEqual(['confirmed', 'confirmed', 'confirmed']);
    expect(m.items[0]!.attestations[0]!.ots.bitcoin![0]!.height).toBe(height);

    const ver = await verifyCase(fs, ROOT);
    expect(ver.every((r) => r.ok)).toBe(true);
    expect(ver[0]!.attestations[0]).toMatchObject({ signatureValid: true, fileHashMatches: true, caseIdMatches: true, ots: { digestMatches: true } });

    const issues = checkPackage(m, defaultRules, { hasRtbFileNumber: true });
    expect(hasErrors(issues)).toBe(false);

    const out = new MemoryFileSystem();
    const res = await exportPackage(fs, ROOT, { outDir: '/export/pkg', outFs: out, secrets, generatedAt: new Date('2024-03-01T12:00:00Z') });
    const files = await listFilesRecursive(out, '/export/pkg');
    expect(files).toEqual(
      expect.arrayContaining([
        '00-Digital-Evidence-Details-Summary.html',
        '00-Digital-Evidence-Details-Summary.pdf',
        '01-Living-room-carpet-stain-2023-02-02.jpg',
        '02-Move-in-walkthrough-2023-02-01.mp4',
        'README.txt',
        'SHA256SUMS',
        'verification/01-Living-room-carpet-stain-2023-02-02.jpg.eas.json',
        'verification/01-Living-room-carpet-stain-2023-02-02.jpg.eas.json.ots',
        'verification/Verification-Appendix.html',
        'verification/Verification-Appendix.pdf',
        'verification/manifest.json',
        'verification/verify-eas.mjs',
      ]),
    );
    expect(files.some((f) => /^03-Phone-call-with-landlord-\d{4}-\d{2}-\d{2}\.txt$/.test(f))).toBe(true);
    expect(res.manifest.files).toHaveLength(3);

    // The exported photo is byte-identical to the original.
    expect(sha(await out.readFile('/export/pkg/01-Living-room-carpet-stain-2023-02-02.jpg'))).toBe(sha(photo));

    // SHA256SUMS lines are correct.
    const sums = new TextDecoder().decode(await out.readFile('/export/pkg/SHA256SUMS')).trim().split('\n');
    for (const line of sums) {
      const [hash, name] = line.split('  ');
      expect(sha(await out.readFile(`/export/pkg/${name}`))).toBe(hash);
    }

    // The exported .ots proves the exported .eas.json, per the reference implementation.
    const attBytes = await out.readFile('/export/pkg/verification/01-Living-room-carpet-stain-2023-02-02.jpg.eas.json');
    const ref = RefOTS.DetachedTimestampFile.deserialize(Array.from(await out.readFile('/export/pkg/verification/01-Living-room-carpet-stain-2023-02-02.jpg.eas.json.ots')));
    expect(Buffer.from(ref.fileDigest()).toString('hex')).toBe(sha(attBytes));

    // The access code and signing key never leave the case.
    for (const f of files) {
      const text = Buffer.from(await out.readFile(`/export/pkg/${f}`)).toString('latin1');
      expect(text).not.toContain('SECRET-CODE-77');
      expect(text).not.toContain(secrets.signingKey.slice(2));
    }
    const summary = new TextDecoder().decode(await out.readFile('/export/pkg/00-Digital-Evidence-Details-Summary.html'));
    expect(summary).toContain('910001234');
    expect(summary).toContain('00:42 — Carpet stain visible');
    const pdf = await out.readFile('/export/pkg/00-Digital-Evidence-Details-Summary.pdf');
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');

    // Zip it and read it back.
    await zipDirectory(out, '/export/pkg', '/export/pkg.zip', { rootName: 'pkg' });
    const unzipped = unzipSync(await out.readFile('/export/pkg.zip'));
    expect(Object.keys(unzipped).sort()).toEqual(files.map((f) => `pkg/${f}`).sort());
    expect(sha(unzipped['pkg/01-Living-room-carpet-stain-2023-02-02.jpg']!)).toBe(sha(photo));
  });

  test('verify catches a changed original, attestation or proof', async () => {
    await addEvidence(fs, ROOT, { source: bytesOf(photo), originalName: 'a.jpg', description: 'd', significance: 's' }, secrets);
    await stampCase(fs, ROOT, net.fetch, otsCfg);
    const m = await loadCase(fs, ROOT);
    const item = m.items[0]!;

    const tampered = photo.slice();
    tampered[10] = tampered[10]! ^ 1;
    await fs.writeFile(`${ROOT}/${item.original.path}`, tampered);
    let r = (await verifyCase(fs, ROOT))[0]!;
    expect(r.ok).toBe(false);
    expect(r.problems).toContain('Original file has changed since it was added');

    await fs.writeFile(`${ROOT}/${item.original.path}`, photo);
    const attPath = `${ROOT}/${item.attestations[0]!.path}`;
    const att = new TextDecoder().decode(await fs.readFile(attPath));
    await fs.writeFile(attPath, new TextEncoder().encode(att.replace('{', '{ ')));
    r = (await verifyCase(fs, ROOT))[0]!;
    expect(r.problems).toEqual(expect.arrayContaining(['Attestation file has changed since it was signed', 'Timestamp proof is for a different attestation file']));
  });

  test('editing, re-attesting, reordering and removing', async () => {
    await addEvidence(fs, ROOT, { source: bytesOf(photo), originalName: 'first.jpg' }, secrets);
    await addEvidence(fs, ROOT, { source: bytesOf(video), originalName: 'second.mp4' }, secrets);
    await updateEvidence(fs, ROOT, 1, { title: 'Broken heater', description: 'Heater dial snapped off' });
    let m = await loadCase(fs, ROOT);
    expect(attestationIsStale(m.items[0]!)).toBe(true);
    const rec = await reattest(fs, ROOT, 1, secrets);
    m = await loadCase(fs, ROOT);
    expect(m.items[0]!.attestations).toHaveLength(2);
    expect(rec.refUid).toBe(m.items[0]!.attestations[0]!.uid);
    expect(attestationIsStale(m.items[0]!)).toBe(false);

    await moveEvidence(fs, ROOT, 2, 1);
    m = await loadCase(fs, ROOT);
    expect([...m.items].sort((a, b) => a.seq - b.seq).map((i) => i.original.originalName)).toEqual(['second.mp4', 'first.jpg']);

    await removeEvidence(fs, ROOT, 1);
    m = await loadCase(fs, ROOT);
    expect(m.items.map((i) => [i.seq, i.original.originalName])).toEqual([[1, 'first.jpg']]);
    expect((await verifyCase(fs, ROOT))[0]!.ok).toBe(true);

    await expect(updateEvidence(fs, ROOT, 1, { keyPoints: [{ at: '1m23s', note: 'x' }] })).rejects.toThrow(/Time code/);
  });

  test('RTB details stay encrypted and can be changed', async () => {
    const raw = new TextDecoder().decode(await fs.readFile(`${ROOT}/secrets.enc.json`));
    if (fs instanceof MemoryFileSystem) expect(raw).not.toContain('SECRET-CODE-77');
    expect(new TextDecoder().decode(await fs.readFile(`${ROOT}/case.json`))).not.toContain('910001234');
    await updateRtbDetails(fs, ROOT, unlock, { rtbFileNumber: '910009999', disputeAccessCode: '' });
    const s = await unlockCase(fs, ROOT, unlock);
    expect(s.rtbFileNumber).toBe('910009999');
    expect(s.disputeAccessCode).toBeUndefined();
    await expect(unlockCase(fs, ROOT, { passphrase: 'nope' })).rejects.toThrow(/wrong passphrase/);
  });
});

describe('package rules', () => {
  let fs: MemoryFileSystem;
  let secrets: CaseSecrets;
  beforeEach(async () => {
    fs = new MemoryFileSystem();
    secrets = await setup(fs);
  });

  test('flags missing details, web links, timecodes and size', async () => {
    const tiny = (n: number) => bytesOf(new Uint8Array(n));
    await addEvidence(fs, ROOT, { source: tiny(10), originalName: 'listing.url', title: 'Rental listing' }, secrets);
    await addEvidence(fs, ROOT, { source: tiny(10), originalName: 'call.m4a', description: 'Call', significance: 'Matters' }, secrets);
    const rules = { ...defaultRules, upload: { maxBytesNonVideo: 100, maxBytesVideo: 1000 } };
    await addEvidence(fs, ROOT, { source: tiny(500), originalName: 'big.jpg', description: 'd', significance: 's' }, secrets);
    const m = await loadCase(fs, ROOT);
    const codes = checkPackage(m, rules).map((i) => `${i.seq ?? '-'}:${i.code}`);
    expect(codes).toEqual(expect.arrayContaining(['1:web-link', '1:no-description', '1:no-significance', '2:no-timecodes', '3:too-large', '3:unstamped']));
    await expect(exportPackage(fs, ROOT, { outDir: '/out', rules })).rejects.toBeInstanceOf(PackageHasErrors);
  });

  test('uses derived parts for an oversized video', async () => {
    const rules = { ...defaultRules, upload: { maxBytesNonVideo: 100, maxBytesVideo: 1000 } };
    const big = new Uint8Array(nodeRandom(2500));
    const item = await addEvidence(fs, ROOT, { source: bytesOf(big), originalName: 'long.mp4', title: 'Noise at night', description: 'd', significance: 's', keyPoints: [{ at: '1:02:03', note: 'Loud music' }] }, secrets);
    for (let i = 0; i < 3; i++) {
      await addDerivedFile(fs, ROOT, item.id, { source: bytesOf(big.subarray(i * 900, (i + 1) * 900)), name: `long-part${i + 1}.mp4`, reason: 'split', tool: 'test', part: i + 1, partCount: 3, startSeconds: i * 1800, durationSeconds: 1800 }, secrets);
    }
    const m = await loadCase(fs, ROOT);
    const plan = planPackage(m, rules);
    expect(plan.map((p) => p.fileName)).toEqual([
      expect.stringMatching(/^01-Noise-at-night-\d{4}-\d{2}-\d{2}-part1of3\.mp4$/),
      expect.stringMatching(/part2of3\.mp4$/),
      expect.stringMatching(/part3of3\.mp4$/),
    ]);
    expect(checkPackage(m, rules).filter((i) => i.code === 'too-large')).toEqual([]);
    const out = new MemoryFileSystem();
    const res = await exportPackage(fs, ROOT, { outDir: '/out', outFs: out, rules, allowErrors: true });
    expect(res.manifest.files.map((f) => f.number)).toEqual(['1 (part 1 of 3)', '1 (part 2 of 3)', '1 (part 3 of 3)']);
    expect(res.manifest.files[0]!.derivedFrom).toMatchObject({ reason: 'split', sha256: sha(big) });
    expect(res.manifest.files.map((f) => f.keyPoints)).toEqual([[], [], [{ at: '02:03', note: 'Loud music (at 1:02:03 in the full recording)' }]]);
    const v = await verifyCase(fs, ROOT);
    expect(v[0]!.ok).toBe(true);
    expect(v[0]!.attestations).toHaveLength(4);
  });
});

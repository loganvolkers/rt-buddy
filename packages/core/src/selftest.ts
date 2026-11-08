import { bytesToUtf8, concatBytes, utf8ToBytes } from './bytes';
import {
  addEvidence,
  addNote,
  createCase,
  loadCase,
  stampCase,
  unlockCase,
  updateEvidence,
  upgradeCase,
  verifyCase,
} from './case';
import { checkPackage, hasErrors } from './checks';
import { createSigningKey, newCaseId, signEvidence, verifyEvidenceAttestation } from './eas';
import { readExifCaptureDate } from './exif';
import { type FileSystemPort, joinPath } from './fs';
import { sha256Stream } from './hash';
import { localDate } from './naming';
import { DEFAULT_OTS_CONFIG, FakeCalendarNetwork } from './ots';
import { exportPackage, listFilesRecursive, zipDirectory } from './package';
import { importCaseBackup, writeCaseBackup } from './backup';
import { defaultRules } from './rules';
import { type AesGcmProvider, EncryptedFileSystem, decryptStream, encryptStream, nobleAesGcm } from './vault';
import { renderPdf } from './docs';
import { type ScryptParams, openSecrets, sealSecrets } from './secrets';

/**
 * A self-test of everything core needs from the JavaScript engine and the
 * file system it runs on. It runs in Node (unit tests) and on the phone under
 * Hermes (Diagnostics screen, driven by Speedrun in CI), so engine gaps such as
 * a missing Intl feature show up as a failed check, not a crash in the field.
 * It never touches the network: stamping uses an in-memory calendar.
 */

export interface SelfTestCheck {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

export interface SelfTestResult {
  ok: boolean;
  checks: SelfTestCheck[];
  /** Throughput figures in MB/s, for spotting slow phones. */
  speed: { sha256: number; vaultWrite: number; vaultRead: number; nativeSha256?: number };
  engine: string;
}

export interface SelfTestOptions {
  /** Plain file system to run in. Everything is created under scratchDir and removed afterwards. */
  fs: FileSystemPort;
  scratchDir: string;
  /** Size of the large-file test. Default 64 MB. */
  sizeMB?: number;
  /** scrypt settings for the passphrase check. Defaults to the real backup settings; tests pass lighter ones. */
  scrypt?: ScryptParams;
  /** Platform AES-GCM to test (phones pass the native one). Checked against the built-in one. */
  aes?: AesGcmProvider;
  now?: () => number;
  onCheck?: (c: SelfTestCheck) => void;
}

async function* pattern(totalBytes: number, chunk = 1 << 20): AsyncGenerator<Uint8Array> {
  const block = new Uint8Array(chunk);
  for (let i = 0; i < chunk; i++) block[i] = (i * 31 + 7) & 0xff;
  for (let sent = 0; sent < totalBytes; sent += chunk) yield sent + chunk <= totalBytes ? block : block.subarray(0, totalBytes - sent);
}

function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 4096)));
  return s;
}

function engineName(): string {
  const g = globalThis as { HermesInternal?: unknown; process?: { versions?: { node?: string } } };
  if (g.HermesInternal) return 'hermes';
  if (g.process?.versions?.node) return `node ${g.process.versions.node}`;
  return 'unknown';
}

export async function runSelfTest(opts: SelfTestOptions): Promise<SelfTestResult> {
  const now = opts.now ?? (() => Date.now());
  const size = (opts.sizeMB ?? 64) * 1_000_000;
  const checks: SelfTestCheck[] = [];
  const speed: SelfTestResult['speed'] = { sha256: 0, vaultWrite: 0, vaultRead: 0 };
  const dir = opts.scratchDir;

  const check = async (name: string, fn: () => Promise<string | void>) => {
    const t0 = now();
    let c: SelfTestCheck;
    try {
      const detail = await fn();
      c = { name, ok: true, ms: now() - t0, ...(detail ? { detail } : {}) };
    } catch (e) {
      c = { name, ok: false, ms: now() - t0, detail: e instanceof Error ? `${e.message}` : String(e) };
    }
    checks.push(c);
    opts.onCheck?.(c);
  };
  const mbps = (ms: number) => Math.round((size / 1_000_000 / Math.max(ms, 1)) * 1000 * 10) / 10;

  const aes = opts.aes ?? nobleAesGcm;
  await opts.fs.remove(dir);
  await opts.fs.mkdirp(dir);

  if (opts.aes) {
    await check('platform AES-GCM matches the built-in one', async () => {
      const key = new Uint8Array(32).map((_, i) => i * 3);
      const data = new Uint8Array(300_000).map((_, i) => (i * 7) & 0xff);
      const collect = async (it: AsyncIterable<Uint8Array>) => {
        const parts: Uint8Array[] = [];
        for await (const c of it) parts.push(c);
        return concatBytes(...parts);
      };
      const one = async function* () {
        yield data;
      };
      const native = await collect(encryptStream(one(), key, { chunkSize: 65536, aes }));
      const back = await collect(decryptStream((async function* () { yield native; })(), key, { aes: nobleAesGcm }));
      if (back.length !== data.length || back.some((b, i) => b !== data[i])) throw new Error('native output does not decrypt with the built-in AES-GCM');
      const builtIn = await collect(encryptStream(one(), key, { chunkSize: 65536, aes: nobleAesGcm }));
      const back2 = await collect(decryptStream((async function* () { yield builtIn; })(), key, { aes }));
      if (back2.length !== data.length || back2.some((b, i) => b !== data[i])) throw new Error('built-in output does not decrypt with the native AES-GCM');
    });
  }

  await check('engine: random, BigInt, Intl time zones, normalize', async () => {
    const c = (globalThis as { crypto?: { getRandomValues?: unknown } }).crypto;
    if (typeof c?.getRandomValues !== 'function') throw new Error('crypto.getRandomValues missing');
    if (BigInt(2) ** BigInt(64) !== 18446744073709551616n) throw new Error('BigInt broken');
    const d = localDate('2023-02-03T05:00:00Z', 'America/Vancouver');
    if (d !== '2023-02-02') throw new Error(`time zone conversion gave ${d}`);
    if ('Café'.normalize('NFKD').length !== 5) throw new Error('String.normalize unsupported');
  });

  await check('EXIF date reading', async () => {
    // Minimal JPEG with no EXIF must return null, not throw.
    if (readExifCaptureDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), 'UTC') !== null) throw new Error('unexpected date');
  });

  let expectedHash = '';
  await check(`SHA-256 of ${size / 1_000_000} MB`, async () => {
    const t0 = now();
    const r = await sha256Stream(pattern(size));
    speed.sha256 = mbps(now() - t0);
    expectedHash = r.hex;
    return `${speed.sha256} MB/s`;
  });

  if (opts.fs.sha256) {
    await check(`native SHA-256 of ${size / 1_000_000} MB`, async () => {
      const p = joinPath(dir, 'plain.bin');
      await opts.fs.writeStream(p, pattern(size));
      const t0 = now();
      const hex = await opts.fs.sha256!(p);
      speed.nativeSha256 = mbps(now() - t0);
      await opts.fs.remove(p);
      if (hex.toLowerCase() !== expectedHash) throw new Error('native hash differs from the built-in one');
      return `${speed.nativeSha256} MB/s`;
    });
  }

  await check(`vault write and read ${size / 1_000_000} MB`, async () => {
    const key = new Uint8Array(32).map((_, i) => i);
    const vault = new EncryptedFileSystem(opts.fs, key, { aes });
    const p = joinPath(dir, 'vault', 'big.bin');
    let t0 = now();
    await vault.writeStream(p, pattern(size));
    speed.vaultWrite = mbps(now() - t0);
    t0 = now();
    const back = await sha256Stream(vault.readStream(p));
    speed.vaultRead = mbps(now() - t0);
    if (back.hex !== expectedHash || back.size !== size) throw new Error('decrypted data does not match');
    if ((await vault.size(p)) !== size) throw new Error('plaintext size wrong');
    await opts.fs.remove(p);
    return `write ${speed.vaultWrite} MB/s, read ${speed.vaultRead} MB/s`;
  });

  await check('EAS sign and verify', async () => {
    const key = createSigningKey();
    const signed = await signEvidence(key, { fileSha256: 'ab'.repeat(32), capturedAt: new Date(), caseId: newCaseId(), description: 'Self-test — é ü 日本' });
    const v = verifyEvidenceAttestation(signed.text);
    if (!v.valid || v.claim?.description !== 'Self-test — é ü 日本') throw new Error(v.reason ?? 'claim mismatch');
  });

  await check('passphrase key derivation (scrypt, backup settings)', async () => {
    const env = await sealSecrets({ ok: true }, { passphrase: 'self-test', ...(opts.scrypt ? { scrypt: opts.scrypt } : {}) });
    const back = await openSecrets<{ ok: boolean }>(env, { passphrase: 'self-test' });
    if (!back.ok) throw new Error('round trip failed');
  });

  await check('PDF rendering', async () => {
    const pdf = await renderPdf({ title: 'Self-test', blocks: [{ type: 'h1', text: 'Self-test' }, { type: 'p', text: 'Accents: café, naïve. Other scripts: 日本語.' }] });
    if (pdf.length < 500) throw new Error('PDF too small');
  });

  await check('full case: capture, stamp, upgrade, verify, export, backup, restore', async () => {
    const key = new Uint8Array(32).map((_, i) => 255 - i);
    const fs = new EncryptedFileSystem(opts.fs, key, { aes });
    const root = joinPath(dir, 'case');
    await createCase(fs, root, { title: 'Self-test', rtbFileNumber: '910000000', disputeAccessCode: 'SELFTEST-CODE' }, { key });
    const secrets = await unlockCase(fs, root, { key });
    const item = await addEvidence(fs, root, { source: pattern(2_000_000), originalName: 'photo.jpg', title: 'Test photo', description: 'Pattern data', significance: 'Self-test' }, secrets);
    await addNote(fs, root, { title: 'Test note', text: 'A note.', significance: 'Self-test' }, secrets);
    await updateEvidence(fs, root, item.id, { description: 'Pattern data, edited' });
    const cals = ['https://selftest-a.invalid', 'https://selftest-b.invalid'];
    const net = new FakeCalendarNetwork(cals);
    const cfg = { ...DEFAULT_OTS_CONFIG, calendars: cals, upgradeWhitelist: cals };
    const s = await stampCase(fs, root, net.fetch, cfg);
    if (s.stamped !== 2) throw new Error(`stamped ${s.stamped} of 2`);
    net.mine();
    const u = await upgradeCase(fs, root, net.fetch, cfg);
    if (u.confirmed !== 2) throw new Error(`confirmed ${u.confirmed} of 2`);
    const v = await verifyCase(fs, root);
    if (!v.every((r) => r.ok)) throw new Error(v.flatMap((r) => r.problems).join('; '));
    const m = await loadCase(fs, root);
    if (hasErrors(checkPackage(m, defaultRules))) throw new Error('package checks failed');

    const out = joinPath(dir, 'export');
    const res = await exportPackage(fs, root, { outDir: joinPath(out, 'pkg'), outFs: opts.fs, secrets });
    for (const f of await listFilesRecursive(opts.fs, joinPath(out, 'pkg'))) {
      const text = latin1((await opts.fs.readFile(joinPath(out, 'pkg', f))).subarray(0, 200_000));
      if (text.includes('SELFTEST-CODE')) throw new Error(`access code leaked into ${f}`);
    }
    await zipDirectory(opts.fs, joinPath(out, 'pkg'), joinPath(out, 'pkg.zip'), { rootName: 'pkg' });
    if ((await opts.fs.size(joinPath(out, 'pkg.zip'))) < 2_000_000) throw new Error('zip too small');

    await writeCaseBackup(fs, root, { key }, { fs: opts.fs, path: joinPath(out, 'backup.zip') }, 'self-test passphrase', { scrypt: { N: 2 ** 12, r: 8, p: 1 } });
    const restored = joinPath(dir, 'restored');
    await importCaseBackup(opts.fs.readStream(joinPath(out, 'backup.zip')), fs, restored, 'self-test passphrase', { key });
    if (!(await verifyCase(fs, restored)).every((r) => r.ok)) throw new Error('restored case does not verify');
    return `${res.files.length} package files`;
  });

  await check('UTF-8 text survives the vault', async () => {
    const key = new Uint8Array(32).fill(9);
    const fs = new EncryptedFileSystem(opts.fs, key, { aes });
    const text = 'Notes — “quotes”, café, 日本語, emoji 🏠';
    await fs.writeFile(joinPath(dir, 'utf8.txt'), utf8ToBytes(text));
    const back = bytesToUtf8(await fs.readFile(joinPath(dir, 'utf8.txt')));
    if (back !== text) throw new Error(`got ${back}`);
  });

  await opts.fs.remove(dir);
  return { ok: checks.every((c) => c.ok), checks, speed, engine: engineName() };
}

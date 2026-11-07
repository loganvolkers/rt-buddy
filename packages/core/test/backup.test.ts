import { randomBytes as nodeRandom } from 'node:crypto';
import { zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import {
  EncryptedFileSystem,
  MemoryFileSystem,
  addEvidence,
  createCase,
  importCaseBackup,
  loadCase,
  unlockCase,
  unzipTo,
  verifyCase,
  writeCaseBackup,
} from '../src';

const FAST = { N: 2 ** 10, r: 8, p: 1 };

async function* stream(data: Uint8Array, chunk = 7000) {
  for (let o = 0; o < data.length; o += chunk) yield data.subarray(o, o + chunk);
}

describe('case backup and restore', () => {
  test('phone vault → backup zip → desktop folder → backup zip → phone vault', async () => {
    const phoneKey = new Uint8Array(nodeRandom(32));
    const phone = new EncryptedFileSystem(new MemoryFileSystem(), phoneKey, 4096);
    await createCase(phone, '/cases/c1', { title: 'Mould', rtbFileNumber: '910000001', disputeAccessCode: 'CODE' }, { key: phoneKey });
    const s = await unlockCase(phone, '/cases/c1', { key: phoneKey });
    const video = new Uint8Array(nodeRandom(1_500_000));
    await addEvidence(phone, '/cases/c1', { source: stream(video), originalName: 'mould.mp4', description: 'd', significance: 's' }, s);

    const shared = new MemoryFileSystem(); // stands in for Google Drive / a USB stick
    await writeCaseBackup(phone, '/cases/c1', { key: phoneKey }, { fs: shared, path: '/backup.zip' }, 'backup pass', { scrypt: FAST, folderName: 'mould' });
    // The zip is in the open format, with secrets sealed by the passphrase only.
    const zipText = Buffer.from(await shared.readFile('/backup.zip')).toString('latin1');
    expect(zipText).toContain('mould/case.json');
    expect(zipText).not.toContain('CODE');

    const desktop = new MemoryFileSystem();
    const restored = await importCaseBackup(shared.readStream('/backup.zip'), desktop, '/home/me/mould', 'backup pass', { passphrase: 'desktop pass', scrypt: FAST });
    expect(restored.title).toBe('Mould');
    expect((await verifyCase(desktop, '/home/me/mould')).every((r) => r.ok)).toBe(true);
    expect(await unlockCase(desktop, '/home/me/mould', { passphrase: 'desktop pass' })).toMatchObject({ rtbFileNumber: '910000001', disputeAccessCode: 'CODE', signingKey: s.signingKey });
    expect(await desktop.exists('/home/me/mould.importing')).toBe(false);

    // And back to a new phone.
    await writeCaseBackup(desktop, '/home/me/mould', { passphrase: 'desktop pass' }, { fs: shared, path: '/back.zip' }, 'second pass', { scrypt: FAST });
    const key2 = new Uint8Array(nodeRandom(32));
    const phone2 = new EncryptedFileSystem(new MemoryFileSystem(), key2, 4096);
    await importCaseBackup(shared.readStream('/back.zip', ), phone2, '/cases/c9', 'second pass', { key: key2 });
    expect((await loadCase(phone2, '/cases/c9')).items).toHaveLength(1);
    expect((await verifyCase(phone2, '/cases/c9')).every((r) => r.ok)).toBe(true);
  });

  test('wrong passphrase leaves nothing behind', async () => {
    const fs = new MemoryFileSystem();
    await createCase(fs, '/c', { title: 'x' }, { passphrase: 'a', scrypt: FAST });
    await writeCaseBackup(fs, '/c', { passphrase: 'a' }, { fs, path: '/b.zip' }, 'right', { scrypt: FAST });
    await expect(importCaseBackup(fs.readStream('/b.zip'), fs, '/d', 'wrong', { passphrase: 'z', scrypt: FAST })).rejects.toThrow(/wrong passphrase/);
    expect(await fs.exists('/d')).toBe(false);
    expect(await fs.exists('/d.importing')).toBe(false);
  });

  test('refuses archives that escape the folder', async () => {
    const fs = new MemoryFileSystem();
    const evil = zipSync({ '../../etc/passwd': new Uint8Array([1]) }, { level: 0 });
    await expect(unzipTo(stream(evil), fs, '/safe')).rejects.toThrow(/Unsafe path/);
    const ok = zipSync({ 'a/b.txt': new TextEncoder().encode('hi'), 'c.bin': new Uint8Array(nodeRandom(100_000)) }, { level: 6 });
    expect(await unzipTo(stream(ok, 999), fs, '/safe')).toEqual(['a/b.txt', 'c.bin']);
    expect(new TextDecoder().decode(await fs.readFile('/safe/a/b.txt'))).toBe('hi');
  });
});

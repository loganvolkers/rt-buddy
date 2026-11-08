import { createCipheriv, createDecipheriv, createHash, randomBytes as nodeRandom } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import {
  type AesGcmProvider,
  MemoryFileSystem,
  addEvidence,
  createCase,
  exportPackage,
  hashStoredFile,
  loadCase,
  runSelfTest,
  unlockCase,
  verifyCase,
} from '../src';

/** Stands in for the phone: a store with native hashing, and a platform AES-GCM. */
class NativeHashFs extends MemoryFileSystem {
  calls = 0;
  async sha256(path: string) {
    this.calls++;
    return createHash('sha256').update(await this.readFile(path)).digest('hex');
  }
}

const nodeAes: AesGcmProvider = {
  importKey: async (raw) => Buffer.from(raw),
  seal: async (k, nonce, aad, pt) => {
    const c = createCipheriv('aes-256-gcm', k as Buffer, nonce);
    c.setAAD(aad);
    return new Uint8Array(Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]));
  },
  open: async (k, nonce, aad, ct) => {
    const d = createDecipheriv('aes-256-gcm', k as Buffer, nonce);
    d.setAAD(aad);
    d.setAuthTag(ct.subarray(ct.length - 16));
    return new Uint8Array(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]));
  },
};

const FAST = { N: 2 ** 10, r: 8, p: 1 };
const unlock = { passphrase: 'p', scrypt: FAST };
async function* bytes(b: Uint8Array) {
  yield b;
}

describe('hooks for native hashing and encryption', () => {
  test('addEvidence records a precomputed hash and the case still verifies', async () => {
    const fs = new MemoryFileSystem();
    await createCase(fs, '/c', { title: 't' }, unlock);
    const s = await unlockCase(fs, '/c', unlock);
    const data = new Uint8Array(nodeRandom(10_000));
    const hex = createHash('sha256').update(data).digest('hex');
    const item = await addEvidence(fs, '/c', { source: bytes(data), originalName: 'a.jpg', sha256: hex.toUpperCase(), description: 'd', significance: 's' }, s);
    expect(item.original).toMatchObject({ sha256: hex, size: 10_000 });
    expect((await verifyCase(fs, '/c'))[0]!.ok).toBe(true);
    await expect(addEvidence(fs, '/c', { source: bytes(data), originalName: 'b.jpg', sha256: 'nope' }, s)).rejects.toThrow(/64 hex/);
  });

  test('a wrong precomputed hash is caught by verify', async () => {
    const fs = new MemoryFileSystem();
    await createCase(fs, '/c', { title: 't' }, unlock);
    const s = await unlockCase(fs, '/c', unlock);
    await addEvidence(fs, '/c', { source: bytes(new Uint8Array(10)), originalName: 'a.jpg', sha256: 'ab'.repeat(32) }, s);
    expect((await verifyCase(fs, '/c'))[0]!.problems).toContain('Original file has changed since it was added');
  });

  test('export uses the output store’s native hash when it has one', async () => {
    const fs = new MemoryFileSystem();
    await createCase(fs, '/c', { title: 't' }, unlock);
    const s = await unlockCase(fs, '/c', unlock);
    const data = new Uint8Array(nodeRandom(5000));
    await addEvidence(fs, '/c', { source: bytes(data), originalName: 'a.jpg', description: 'd', significance: 's' }, s);
    const out = new NativeHashFs();
    const res = await exportPackage(fs, '/c', { outDir: '/pkg', outFs: out, allowErrors: true });
    expect(out.calls).toBeGreaterThan(0);
    expect(res.manifest.files[0]!.sha256).toBe(createHash('sha256').update(data).digest('hex'));
    expect(await hashStoredFile(out, `/pkg/${res.manifest.files[0]!.fileName}`)).toBe(res.manifest.files[0]!.sha256);
    expect((await loadCase(fs, '/c')).items).toHaveLength(1);
  });

  test('self-test checks a platform AES-GCM against the built-in one', async () => {
    const r = await runSelfTest({ fs: new NativeHashFs(), scratchDir: '/st', sizeMB: 2, aes: nodeAes, scrypt: FAST });
    expect(r.checks.find((c) => c.name.startsWith('platform AES-GCM'))?.ok).toBe(true);
    expect(r.checks.find((c) => c.name.startsWith('native SHA-256'))?.ok).toBe(true);
    expect(r.speed.nativeSha256).toBeGreaterThan(0);
    expect(r.ok).toBe(true);

    const broken: AesGcmProvider = { ...nodeAes, seal: async (k, n, a, pt) => (await nodeAes.seal(k, n, a, pt)).map((b) => b ^ 1) };
    const bad = await runSelfTest({ fs: new MemoryFileSystem(), scratchDir: '/st', sizeMB: 1, aes: broken, scrypt: FAST });
    expect(bad.checks.find((c) => c.name.startsWith('platform AES-GCM'))?.ok).toBe(false);
  }, 120_000);
});

import { randomBytes as nodeRandom } from 'node:crypto';
import { Offchain, OffchainAttestationVersion, EAS } from '@ethereum-attestation-service/eas-sdk';
import { describe, expect, test } from 'vitest';
import { concatBytes } from '../src/bytes';
import {
  EAS_DOMAIN_CONFIG,
  EVIDENCE_SCHEMA_UID,
  createSigningKey,
  newCaseId,
  signEvidence,
  signerAddress,
  verifyEvidenceAttestation,
} from '../src/eas';
import { MemoryFileSystem } from '../src/fs';
import { WrongKeyError, openSecrets, sealSecrets } from '../src/secrets';
import { EncryptedFileSystem, VaultDecryptError, decryptStream, encryptStream, encryptStreamV1, plaintextSize } from '../src/vault';

const FAST_SCRYPT = { N: 2 ** 10, r: 8, p: 1 };

async function collect(it: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const c of it) parts.push(c);
  return concatBytes(...parts);
}

async function* from(...chunks: Uint8Array[]) {
  for (const c of chunks) yield c;
}

describe('EAS offchain attestations', () => {
  const claim = () => ({
    fileSha256: 'ab'.repeat(32),
    capturedAt: new Date('2023-02-02T18:30:00Z'),
    caseId: newCaseId(),
    description: 'Carpet stain in living room',
  });

  test('sign then verify recovers the claim and signer', async () => {
    const key = createSigningKey();
    const c = claim();
    const signed = await signEvidence(key, c, { signedAt: new Date('2023-02-03T00:00:00Z') });
    const v = verifyEvidenceAttestation(signed.text, signerAddress(key));
    expect(v.valid).toBe(true);
    expect(v.uid).toBe(signed.uid);
    expect(v.signer).toBe(signerAddress(key));
    expect(v.claim).toEqual(c);
    expect(v.signedAt?.toISOString()).toBe('2023-02-03T00:00:00.000Z');
    expect(v.expectedFormat).toBe(true);
    expect(JSON.parse(signed.text).sig.message.schema).toBe(EVIDENCE_SCHEMA_UID);
  });

  test('the official SDK verifies our file after a JSON round trip', async () => {
    const key = createSigningKey();
    const signed = await signEvidence(key, claim());
    const pkg = JSON.parse(signed.text);
    const off = new Offchain(
      { address: EAS_DOMAIN_CONFIG.address, version: EAS_DOMAIN_CONFIG.version, chainId: EAS_DOMAIN_CONFIG.chainId },
      OffchainAttestationVersion.Version2,
      new EAS(EAS_DOMAIN_CONFIG.address),
    );
    pkg.sig.message.time = BigInt(pkg.sig.message.time);
    pkg.sig.message.expirationTime = BigInt(pkg.sig.message.expirationTime);
    expect(off.verifyOffchainAttestationSignature(pkg.signer, pkg.sig)).toBe(true);
  });

  test('any change to the signed data breaks verification', async () => {
    const key = createSigningKey();
    const signed = await signEvidence(key, claim());
    const pkg = JSON.parse(signed.text);
    pkg.sig.message.data = pkg.sig.message.data.replace(/ab/, 'ac');
    expect(verifyEvidenceAttestation(JSON.stringify(pkg)).valid).toBe(false);

    const other = createSigningKey();
    expect(verifyEvidenceAttestation(signed.text, signerAddress(other))).toMatchObject({ valid: false });
    expect(verifyEvidenceAttestation('not json').valid).toBe(false);
  });

  test('re-attestation references the previous UID', async () => {
    const key = createSigningKey();
    const first = await signEvidence(key, claim());
    const second = await signEvidence(key, { ...claim(), description: 'Updated' }, { refUid: first.uid });
    expect(verifyEvidenceAttestation(second.text).refUid).toBe(first.uid);
  });

  test('rejects malformed inputs before signing', async () => {
    const key = createSigningKey();
    await expect(signEvidence(key, { ...claim(), fileSha256: 'xyz' })).rejects.toThrow(/fileSha256/);
    await expect(signEvidence(key, { ...claim(), caseId: 'RTB-123' })).rejects.toThrow(/caseId/);
  });
});

describe('sealed secrets', () => {
  test('passphrase round trip, wrong passphrase fails', async () => {
    const env = await sealSecrets({ rtbFileNumber: '910001234', disputeAccessCode: 'ABC123' }, { passphrase: 'correct horse', scrypt: FAST_SCRYPT });
    expect(JSON.stringify(env)).not.toContain('910001234');
    expect(await openSecrets(env, { passphrase: 'correct horse' })).toEqual({ rtbFileNumber: '910001234', disputeAccessCode: 'ABC123' });
    await expect(openSecrets(env, { passphrase: 'wrong' })).rejects.toBeInstanceOf(WrongKeyError);
  });

  test('raw key round trip', async () => {
    const key = new Uint8Array(nodeRandom(32));
    const env = await sealSecrets({ a: 1 }, { key });
    expect(await openSecrets(env, { key })).toEqual({ a: 1 });
    await expect(openSecrets(env, { key: new Uint8Array(32) })).rejects.toBeInstanceOf(WrongKeyError);
  });
});

describe('vault encryption', () => {
  const key = new Uint8Array(nodeRandom(32));
  const opts = { chunkSize: 1024 };

  test('v2 round trips any size, any chunking', async () => {
    for (const n of [0, 1, 1023, 1024, 1025, 5000]) {
      const data = new Uint8Array(nodeRandom(n));
      const ct = await collect(encryptStream(from(data.subarray(0, 3), data.subarray(3)), key, opts));
      expect(ct[4]).toBe(2);
      expect(plaintextSize(ct.length, { version: 2, chunkSize: 1024 })).toBe(n);
      const pt = await collect(decryptStream(from(ct.subarray(0, 10), ct.subarray(10, 2000), ct.subarray(2000)), key));
      expect(Buffer.from(pt).equals(Buffer.from(data))).toBe(true);
    }
  });

  test('v2 matches a reference AES-256-GCM (Node crypto) chunk by chunk', async () => {
    const { createDecipheriv, hkdfSync } = await import('node:crypto');
    const data = new Uint8Array(nodeRandom(2500));
    const ct = await collect(encryptStream(from(data), key, opts));
    const header = ct.subarray(0, 41);
    const fileKey = Buffer.from(hkdfSync('sha256', key, header.subarray(9, 41), 'rt-buddy vault v2 file key', 32));
    const out: Buffer[] = [];
    const chunks = [ct.subarray(41, 41 + 1040), ct.subarray(41 + 1040, 41 + 2080), ct.subarray(41 + 2080)];
    chunks.forEach((c, i) => {
      const nonce = Buffer.alloc(12);
      nonce.writeBigUInt64BE(BigInt(i), 4);
      const d = createDecipheriv('aes-256-gcm', fileKey, nonce);
      d.setAAD(Buffer.concat([header, Buffer.of(i === 2 ? 1 : 0)]));
      d.setAuthTag(c.subarray(c.length - 16));
      out.push(d.update(c.subarray(0, c.length - 16)), d.final());
    });
    expect(Buffer.concat(out).equals(Buffer.from(data))).toBe(true);
  });

  test('still reads v1 (XChaCha20) files', async () => {
    const data = new Uint8Array(nodeRandom(3000));
    const ct = await collect(encryptStreamV1(from(data), key, 1024));
    expect(ct[4]).toBe(1);
    expect(plaintextSize(ct.length, { version: 1, chunkSize: 1024 })).toBe(3000);
    expect(Buffer.from(await collect(decryptStream(from(ct), key))).equals(Buffer.from(data))).toBe(true);
  });

  test('a custom AES provider interoperates with the built-in one', async () => {
    const { createCipheriv, createDecipheriv } = await import('node:crypto');
    const nodeAes = {
      importKey: async (raw: Uint8Array) => Buffer.from(raw),
      seal: async (k: unknown, nonce: Uint8Array, aad: Uint8Array, pt: Uint8Array) => {
        const c = createCipheriv('aes-256-gcm', k as Buffer, nonce);
        c.setAAD(aad);
        return new Uint8Array(Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]));
      },
      open: async (k: unknown, nonce: Uint8Array, aad: Uint8Array, ct: Uint8Array) => {
        const d = createDecipheriv('aes-256-gcm', k as Buffer, nonce);
        d.setAAD(aad);
        d.setAuthTag(ct.subarray(ct.length - 16));
        return new Uint8Array(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]));
      },
    };
    const data = new Uint8Array(nodeRandom(5000));
    const ct = await collect(encryptStream(from(data), key, { chunkSize: 1024, aes: nodeAes }));
    expect(Buffer.from(await collect(decryptStream(from(ct), key))).equals(Buffer.from(data))).toBe(true);
    const ct2 = await collect(encryptStream(from(data), key, opts));
    expect(Buffer.from(await collect(decryptStream(from(ct2), key, { aes: nodeAes }))).equals(Buffer.from(data))).toBe(true);
  });

  test('detects truncation, tampering and wrong keys', async () => {
    const data = new Uint8Array(nodeRandom(4000));
    const ct = await collect(encryptStream(from(data), key, opts));
    // Drop the final chunk: the new last chunk was not sealed as "last".
    await expect(collect(decryptStream(from(ct.subarray(0, 41 + 3 * 1040)), key))).rejects.toBeInstanceOf(VaultDecryptError);
    const flipped = ct.slice();
    flipped[100] = flipped[100]! ^ 1;
    await expect(collect(decryptStream(from(flipped), key))).rejects.toBeInstanceOf(VaultDecryptError);
    await expect(collect(decryptStream(from(ct), new Uint8Array(32)))).rejects.toBeInstanceOf(VaultDecryptError);
    const v1 = await collect(encryptStreamV1(from(data), key, 1024));
    await expect(collect(decryptStream(from(v1.subarray(0, 25 + 3 * 1040)), key))).rejects.toBeInstanceOf(VaultDecryptError);
  });

  test('EncryptedFileSystem stores ciphertext and reads plaintext', async () => {
    const mem = new MemoryFileSystem();
    const vault = new EncryptedFileSystem(mem, key, opts);
    const data = new TextEncoder().encode('RTB file number 910001234 '.repeat(200));
    await vault.writeFile('/case/secret.txt', data);
    expect(Buffer.from(mem.files.get('/case/secret.txt')!).toString()).not.toContain('910001234');
    expect(Buffer.from(await vault.readFile('/case/secret.txt')).equals(Buffer.from(data))).toBe(true);
    expect(await vault.size('/case/secret.txt')).toBe(data.length);
    expect(await vault.list('/case')).toEqual(['secret.txt']);
  });
});

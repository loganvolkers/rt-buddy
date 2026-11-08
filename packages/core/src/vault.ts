import { gcm } from '@noble/ciphers/aes.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, equalBytes, randomBytes, utf8ToBytes } from './bytes';
import type { FileSystemPort } from './fs';

/**
 * Chunked authenticated encryption for files at rest (the app's vault).
 * Streams, so a 200 MB video is never fully in memory.
 *
 * Version 2 (written by default):
 *   "RTBV" | 2 | chunk size (u32 BE) | 32-byte random salt
 *   then chunks of up to `chunkSize` plaintext bytes, each sealed with
 *   AES-256-GCM under a per-file key HKDF-SHA256(vault key, salt), with
 *   nonce = 4 zero bytes || u64 BE chunk index.
 * Version 1 (read only):
 *   "RTBV" | 1 | chunk size | 16-byte nonce prefix, XChaCha20-Poly1305 under
 *   the vault key with nonce = prefix || u64 BE index.
 *
 * In both, the associated data is the header plus a byte that is 1 only for
 * the last chunk, so reordering, truncating or extending a file fails.
 *
 * Version 2 uses AES-GCM so phones can run it natively (expo-crypto); the
 * per-file key keeps counter nonces unique without coordination.
 */

const MAGIC = utf8ToBytes('RTBV');
const TAG_LEN = 16;
const HEADER_LEN = { 1: 25, 2: 41 } as const;
export const DEFAULT_CHUNK = 1024 * 1024;
const V2_INFO = utf8ToBytes('rt-buddy vault v2 file key');

export class VaultDecryptError extends Error {
  constructor(msg = 'Vault file could not be decrypted (wrong key or damaged file).') {
    super(msg);
    this.name = 'VaultDecryptError';
  }
}

/**
 * AES-256-GCM, supplied by the platform. `seal` returns ciphertext || 16-byte
 * tag; `open` throws if authentication fails. Keys are opaque to core.
 */
export interface AesGcmProvider {
  importKey(raw: Uint8Array): Promise<unknown>;
  seal(key: unknown, nonce: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): Promise<Uint8Array>;
  open(key: unknown, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array>;
}

/** Pure-JavaScript AES-GCM (noble). Fast in Node; phones should pass a native provider. */
export const nobleAesGcm: AesGcmProvider = {
  importKey: async (raw) => Uint8Array.from(raw),
  seal: async (key, nonce, aad, pt) => gcm(key as Uint8Array, nonce, aad).encrypt(pt),
  open: async (key, nonce, aad, ct) => gcm(key as Uint8Array, nonce, aad).decrypt(ct),
};

export interface VaultOptions {
  chunkSize?: number;
  aes?: AesGcmProvider;
}

function u64Nonce(prefix: Uint8Array, index: number, length: number): Uint8Array {
  const n = new Uint8Array(length);
  n.set(prefix, 0);
  new DataView(n.buffer).setBigUint64(length - 8, BigInt(index));
  return n;
}

function aadFor(header: Uint8Array, last: boolean) {
  return concatBytes(header, Uint8Array.of(last ? 1 : 0));
}

/** Re-chunk a byte stream into fixed-size blocks, telling the caller which block is last. */
async function* blocks(source: AsyncIterable<Uint8Array>, size: number): AsyncGenerator<{ block: Uint8Array; last: boolean }> {
  let buf = new Uint8Array(0);
  let pending: Uint8Array | null = null;
  for await (const chunk of source) {
    const data = buf.length ? concatBytes(buf, chunk) : chunk;
    let off = 0;
    while (data.length - off >= size) {
      if (pending) yield { block: pending, last: false };
      pending = data.slice(off, off + size);
      off += size;
    }
    buf = data.slice(off);
  }
  if (buf.length > 0) {
    if (pending) yield { block: pending, last: false };
    yield { block: buf, last: true };
  } else if (pending) {
    yield { block: pending, last: true };
  } else {
    yield { block: new Uint8Array(0), last: true };
  }
}

function fileKey(vaultKey: Uint8Array, salt: Uint8Array): Uint8Array {
  return hkdf(sha256, vaultKey, salt, V2_INFO, 32);
}

export async function* encryptStream(source: AsyncIterable<Uint8Array>, key: Uint8Array, opts: VaultOptions = {}): AsyncGenerator<Uint8Array> {
  if (key.length !== 32) throw new Error('Vault key must be 32 bytes');
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK;
  const aes = opts.aes ?? nobleAesGcm;
  const salt = randomBytes(32);
  const header = new Uint8Array(HEADER_LEN[2]);
  header.set(MAGIC, 0);
  header[4] = 2;
  new DataView(header.buffer).setUint32(5, chunkSize);
  header.set(salt, 9);
  const k = await aes.importKey(fileKey(key, salt));
  const zero = new Uint8Array(4);
  yield header;
  let i = 0;
  for await (const { block, last } of blocks(source, chunkSize)) {
    yield await aes.seal(k, u64Nonce(zero, i++, 12), aadFor(header, last), block);
  }
}

interface ParsedHeader {
  version: 1 | 2;
  chunkSize: number;
  header: Uint8Array;
}

function parseHeader(h: Uint8Array): ParsedHeader | 'need-more' {
  if (h.length < 5) return 'need-more';
  if (!equalBytes(h.subarray(0, 4), MAGIC)) throw new VaultDecryptError('Not a vault file');
  const version = h[4];
  if (version !== 1 && version !== 2) throw new VaultDecryptError(`Unsupported vault file version ${version}`);
  const len = HEADER_LEN[version];
  if (h.length < len) return 'need-more';
  return { version, chunkSize: new DataView(h.buffer, h.byteOffset).getUint32(5), header: h.slice(0, len) };
}

export async function* decryptStream(source: AsyncIterable<Uint8Array>, key: Uint8Array, opts: VaultOptions = {}): AsyncGenerator<Uint8Array> {
  const aes = opts.aes ?? nobleAesGcm;
  const it = source[Symbol.asyncIterator]();
  let head = new Uint8Array(0);
  let parsed: ParsedHeader | 'need-more' = 'need-more';
  while (parsed === 'need-more') {
    const r = await it.next();
    if (r.done) throw new VaultDecryptError('Not a vault file (too short)');
    head = concatBytes(head, r.value);
    parsed = parseHeader(head);
  }
  const { version, chunkSize, header } = parsed;
  const rest = head.slice(header.length);
  async function* body(): AsyncGenerator<Uint8Array> {
    if (rest.length) yield rest;
    for (;;) {
      const r = await it.next();
      if (r.done) return;
      yield r.value;
    }
  }
  let i = 0;
  if (version === 1) {
    const prefix = header.slice(9, 25);
    for await (const { block, last } of blocks(body(), chunkSize + TAG_LEN)) {
      if (block.length < TAG_LEN) throw new VaultDecryptError('Vault file is truncated');
      try {
        yield xchacha20poly1305(key, u64Nonce(prefix, i++, 24), aadFor(header, last)).decrypt(block);
      } catch {
        throw new VaultDecryptError();
      }
    }
    return;
  }
  const k = await aes.importKey(fileKey(key, header.slice(9, 41)));
  const zero = new Uint8Array(4);
  for await (const { block, last } of blocks(body(), chunkSize + TAG_LEN)) {
    if (block.length < TAG_LEN) throw new VaultDecryptError('Vault file is truncated');
    let pt: Uint8Array;
    try {
      pt = await aes.open(k, u64Nonce(zero, i++, 12), aadFor(header, last), block);
    } catch {
      throw new VaultDecryptError();
    }
    yield pt;
  }
}

/** Plaintext size of a vault file, from its size and header. */
export function plaintextSize(cipherSize: number, header: { version: 1 | 2; chunkSize: number }): number {
  const body = cipherSize - HEADER_LEN[header.version];
  const chunks = Math.max(1, Math.ceil(body / (header.chunkSize + TAG_LEN)));
  return body - chunks * TAG_LEN;
}

/** Write vault v1 (XChaCha20-Poly1305). Only for tests of reading older files. */
export async function* encryptStreamV1(source: AsyncIterable<Uint8Array>, key: Uint8Array, chunkSize = 64 * 1024): AsyncGenerator<Uint8Array> {
  const prefix = randomBytes(16);
  const header = new Uint8Array(HEADER_LEN[1]);
  header.set(MAGIC, 0);
  header[4] = 1;
  new DataView(header.buffer).setUint32(5, chunkSize);
  header.set(prefix, 9);
  yield header;
  let i = 0;
  for await (const { block, last } of blocks(source, chunkSize)) {
    yield xchacha20poly1305(key, u64Nonce(prefix, i++, 24), aadFor(header, last)).encrypt(block);
  }
}

/**
 * Wraps a FileSystemPort so every file is encrypted on write and decrypted on
 * read. Case code does not change; the app just hands it this instead of the
 * raw file system.
 */
export class EncryptedFileSystem implements FileSystemPort {
  private readonly opts: VaultOptions;

  constructor(
    readonly inner: FileSystemPort,
    private readonly key: Uint8Array,
    opts: VaultOptions | number = {},
  ) {
    this.opts = typeof opts === 'number' ? { chunkSize: opts } : opts;
  }

  async readFile(path: string) {
    const parts: Uint8Array[] = [];
    for await (const c of this.readStream(path)) parts.push(c);
    return concatBytes(...parts);
  }

  async writeFile(path: string, data: Uint8Array) {
    await this.writeStream(
      path,
      (async function* () {
        yield data;
      })(),
    );
  }

  readStream(path: string) {
    return decryptStream(this.inner.readStream(path), this.key, this.opts);
  }

  async writeStream(path: string, source: AsyncIterable<Uint8Array>) {
    await this.inner.writeStream(path, encryptStream(source, this.key, this.opts));
  }

  async size(path: string) {
    let head = new Uint8Array(0);
    for await (const c of this.inner.readStream(path)) {
      head = concatBytes(head, c);
      const p = parseHeader(head);
      if (p !== 'need-more') return plaintextSize(await this.inner.size(path), p);
    }
    throw new VaultDecryptError('Not a vault file (too short)');
  }

  exists(path: string) {
    return this.inner.exists(path);
  }
  list(dir: string) {
    return this.inner.list(dir);
  }
  isDirectory(path: string) {
    return this.inner.isDirectory(path);
  }
  mkdirp(dir: string) {
    return this.inner.mkdirp(dir);
  }
  rename(from: string, to: string) {
    return this.inner.rename(from, to);
  }
  remove(path: string) {
    return this.inner.remove(path);
  }
}

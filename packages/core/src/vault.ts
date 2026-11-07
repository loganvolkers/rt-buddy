import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { concatBytes, equalBytes, randomBytes, utf8ToBytes } from './bytes';
import type { FileSystemPort } from './fs';

/**
 * Chunked authenticated encryption for files at rest (the app's vault).
 *
 * Layout: "RTBV" | version (1) | chunk size (u32 BE) | 16-byte nonce prefix,
 * then chunks of up to `chunkSize` plaintext bytes, each sealed with
 * XChaCha20-Poly1305 under nonce = prefix || u64 BE index. The header and a
 * "last chunk" flag are bound as associated data, so reordering, truncating
 * or extending the file fails to decrypt. Works as a stream, so a 200 MB
 * video is never fully in memory.
 */

const MAGIC = utf8ToBytes('RTBV');
const VERSION = 1;
const HEADER_LEN = 4 + 1 + 4 + 16;
const TAG_LEN = 16;
export const DEFAULT_CHUNK = 64 * 1024;

export class VaultDecryptError extends Error {
  constructor(msg = 'Vault file could not be decrypted (wrong key or damaged file).') {
    super(msg);
    this.name = 'VaultDecryptError';
  }
}

function nonceFor(prefix: Uint8Array, index: number): Uint8Array {
  const n = new Uint8Array(24);
  n.set(prefix, 0);
  new DataView(n.buffer).setBigUint64(16, BigInt(index));
  return n;
}

function aad(header: Uint8Array, last: boolean) {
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

export async function* encryptStream(source: AsyncIterable<Uint8Array>, key: Uint8Array, chunkSize = DEFAULT_CHUNK): AsyncGenerator<Uint8Array> {
  if (key.length !== 32) throw new Error('Vault key must be 32 bytes');
  const prefix = randomBytes(16);
  const header = new Uint8Array(HEADER_LEN);
  header.set(MAGIC, 0);
  header[4] = VERSION;
  new DataView(header.buffer).setUint32(5, chunkSize);
  header.set(prefix, 9);
  yield header;
  let i = 0;
  for await (const { block, last } of blocks(source, chunkSize)) {
    yield xchacha20poly1305(key, nonceFor(prefix, i++), aad(header, last)).encrypt(block);
  }
}

export async function* decryptStream(source: AsyncIterable<Uint8Array>, key: Uint8Array): AsyncGenerator<Uint8Array> {
  let header: Uint8Array | null = null;
  let rest = new Uint8Array(0);
  async function* body(): AsyncGenerator<Uint8Array> {
    for await (const chunk of source) {
      if (header) {
        yield chunk;
        continue;
      }
      rest = concatBytes(rest, chunk);
      if (rest.length >= HEADER_LEN) {
        header = rest.slice(0, HEADER_LEN);
        const tail = rest.slice(HEADER_LEN);
        if (tail.length) yield tail;
      }
    }
  }
  const gen = body();
  // Peek the first body bytes so the header is parsed before we know the chunk size.
  const first = await gen.next();
  if (!header) throw new VaultDecryptError('Not a vault file (too short)');
  const h: Uint8Array = header;
  if (!equalBytes(h.subarray(0, 4), MAGIC) || h[4] !== VERSION) throw new VaultDecryptError('Not a vault file');
  const chunkSize = new DataView(h.buffer, h.byteOffset).getUint32(5);
  const prefix = h.slice(9, 25);
  async function* all(): AsyncGenerator<Uint8Array> {
    if (!first.done) yield first.value;
    yield* gen;
  }
  let i = 0;
  for await (const { block, last } of blocks(all(), chunkSize + TAG_LEN)) {
    if (block.length < TAG_LEN) throw new VaultDecryptError('Vault file is truncated');
    try {
      yield xchacha20poly1305(key, nonceFor(prefix, i++), aad(h, last)).decrypt(block);
    } catch {
      throw new VaultDecryptError();
    }
  }
}

export function plaintextSize(cipherSize: number, chunkSize = DEFAULT_CHUNK): number {
  const body = cipherSize - HEADER_LEN;
  const full = chunkSize + TAG_LEN;
  const chunks = Math.max(1, Math.ceil(body / full));
  return body - chunks * TAG_LEN;
}

/**
 * Wraps a FileSystemPort so every file is encrypted on write and decrypted on
 * read. Case code does not change; the app just hands it this instead of the
 * raw file system.
 */
export class EncryptedFileSystem implements FileSystemPort {
  constructor(
    readonly inner: FileSystemPort,
    private readonly key: Uint8Array,
    private readonly chunkSize = DEFAULT_CHUNK,
  ) {}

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
    return decryptStream(this.inner.readStream(path), this.key);
  }

  async writeStream(path: string, source: AsyncIterable<Uint8Array>) {
    await this.inner.writeStream(path, encryptStream(source, this.key, this.chunkSize));
  }

  async size(path: string) {
    const head: Uint8Array[] = [];
    for await (const c of this.inner.readStream(path)) {
      head.push(c);
      if (head.reduce((n, x) => n + x.length, 0) >= HEADER_LEN) break;
    }
    const h = concatBytes(...head);
    const chunk = h.length >= HEADER_LEN ? new DataView(h.buffer, h.byteOffset).getUint32(5) : this.chunkSize;
    return plaintextSize(await this.inner.size(path), chunk);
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

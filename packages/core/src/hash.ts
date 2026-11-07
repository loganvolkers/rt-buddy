import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from './bytes';

export type ByteSource = AsyncIterable<Uint8Array> | Iterable<Uint8Array>;

/** SHA-256 of a byte array, as lowercase hex. */
export function sha256Hex(data: Uint8Array): string {
  return bytesToHex(sha256(data));
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  return sha256(data);
}

/**
 * Streaming SHA-256. Feed it chunks of any size, so a 200 MB video never has
 * to sit in memory at once.
 */
export async function sha256Stream(source: ByteSource): Promise<{ hex: string; size: number }> {
  const h = sha256.create();
  let size = 0;
  for await (const chunk of source as AsyncIterable<Uint8Array>) {
    h.update(chunk);
    size += chunk.length;
  }
  return { hex: bytesToHex(h.digest()), size };
}

/**
 * Pass chunks through unchanged while hashing them. Use this to copy a file
 * and hash it in one read. Call result() after the stream is fully consumed.
 */
export function hashingTee(source: ByteSource): {
  stream: AsyncIterable<Uint8Array>;
  result: () => { hex: string; size: number };
} {
  const h = sha256.create();
  let size = 0;
  let done: { hex: string; size: number } | null = null;
  async function* gen() {
    for await (const chunk of source as AsyncIterable<Uint8Array>) {
      h.update(chunk);
      size += chunk.length;
      yield chunk;
    }
    done = { hex: bytesToHex(h.digest()), size };
  }
  return {
    stream: gen(),
    result: () => {
      if (!done) throw new Error('hashingTee: stream not fully consumed');
      return done;
    },
  };
}

export function isSha256Hex(s: string): boolean {
  return /^[0-9a-f]{64}$/.test(s);
}

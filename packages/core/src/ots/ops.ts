import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160, sha1 } from '@noble/hashes/legacy.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, concatBytes, utf8ToBytes } from '../bytes';
import { OtsFormatError, Reader, Writer, compareBytes } from './codec';

export const MAX_MSG_LENGTH = 4096;
export const MAX_ARG_LENGTH = 4096;

export type OpName = 'append' | 'prepend' | 'reverse' | 'hexlify' | 'sha1' | 'ripemd160' | 'sha256' | 'keccak256';

const TAGS: Record<OpName, number> = {
  sha1: 0x02,
  ripemd160: 0x03,
  sha256: 0x08,
  keccak256: 0x67,
  append: 0xf0,
  prepend: 0xf1,
  reverse: 0xf2,
  hexlify: 0xf3,
};

const BY_TAG = new Map<number, OpName>(Object.entries(TAGS).map(([k, v]) => [v, k as OpName]));

export const DIGEST_LENGTH: Partial<Record<OpName, number>> = { sha1: 20, ripemd160: 20, sha256: 32, keccak256: 32 };

export interface Op {
  name: OpName;
  /** Only for append and prepend. */
  arg?: Uint8Array;
}

export function opTag(op: Op): number {
  return TAGS[op.name];
}

export function isBinaryOp(name: OpName): boolean {
  return name === 'append' || name === 'prepend';
}

export function applyOp(op: Op, msg: Uint8Array): Uint8Array {
  if (msg.length > MAX_MSG_LENGTH) throw new OtsFormatError('Message too long');
  let out: Uint8Array;
  switch (op.name) {
    case 'append':
      out = concatBytes(msg, op.arg!);
      break;
    case 'prepend':
      out = concatBytes(op.arg!, msg);
      break;
    case 'reverse':
      out = Uint8Array.from(msg).reverse();
      break;
    case 'hexlify':
      out = utf8ToBytes(bytesToHex(msg));
      break;
    case 'sha1':
      out = sha1(msg);
      break;
    case 'ripemd160':
      out = ripemd160(msg);
      break;
    case 'sha256':
      out = sha256(msg);
      break;
    case 'keccak256':
      out = keccak_256(msg);
      break;
  }
  if (out.length > MAX_MSG_LENGTH) throw new OtsFormatError('Operation result too long');
  return out;
}

export function writeOp(w: Writer, op: Op): void {
  w.byte(opTag(op));
  if (isBinaryOp(op.name)) w.varbytes(op.arg!);
}

export function readOpFromTag(r: Reader, tag: number): Op {
  const name = BY_TAG.get(tag);
  if (!name) throw new OtsFormatError(`Unknown operation tag 0x${tag.toString(16)}`);
  if (isBinaryOp(name)) return { name, arg: r.varbytes(MAX_ARG_LENGTH, 1) };
  return { name };
}

/** Sort order used by the reference implementation: by tag, then by argument bytes. */
export function compareOps(a: Op, b: Op): number {
  const t = opTag(a) - opTag(b);
  if (t !== 0) return t;
  if (a.arg && b.arg) return compareBytes(a.arg, b.arg);
  return 0;
}

export function opKey(op: Op): string {
  return op.arg ? `${op.name}:${bytesToHex(op.arg)}` : op.name;
}

export function opToString(op: Op): string {
  return op.arg ? `${op.name} ${bytesToHex(op.arg)}` : op.name;
}

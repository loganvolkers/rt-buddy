import { bytesToHex, equalBytes, hexToBytes } from '../bytes';
import {
  type Attestation,
  attestationKey,
  attestationToString,
  compareAttestations,
  readAttestation,
  writeAttestation,
} from './attestations';
import { OtsFormatError, Reader, Writer } from './codec';
import { DIGEST_LENGTH, type Op, type OpName, applyOp, compareOps, opKey, opToString, readOpFromTag, writeOp } from './ops';

const RECURSION_LIMIT = 256;

/** A node in an OpenTimestamps proof tree: a message, attestations on it, and operations leading to child nodes. */
export class Timestamp {
  attestations: Attestation[] = [];
  readonly ops = new Map<string, { op: Op; stamp: Timestamp }>();

  constructor(readonly msg: Uint8Array) {}

  /** Add an operation (or return the existing child for it). */
  add(op: Op): Timestamp {
    const key = opKey(op);
    const existing = this.ops.get(key);
    if (existing) return existing.stamp;
    const stamp = new Timestamp(applyOp(op, this.msg));
    this.ops.set(key, { op, stamp });
    return stamp;
  }

  addAttestation(a: Attestation): void {
    const k = attestationKey(a);
    if (!this.attestations.some((x) => attestationKey(x) === k)) this.attestations.push(a);
  }

  removeAttestation(a: Attestation): void {
    const k = attestationKey(a);
    this.attestations = this.attestations.filter((x) => attestationKey(x) !== k);
  }

  /** Merge another proof for the same message into this one. */
  merge(other: Timestamp): void {
    if (!equalBytes(this.msg, other.msg)) throw new OtsFormatError('Cannot merge timestamps for different messages');
    for (const a of other.attestations) this.addAttestation(a);
    for (const [key, { op, stamp }] of other.ops) {
      const mine = this.ops.get(key);
      if (mine) mine.stamp.merge(stamp);
      else this.ops.set(key, { op, stamp });
    }
  }

  /** Every attestation in the tree, with the message it commits to. */
  allAttestations(): { msg: Uint8Array; attestation: Attestation; node: Timestamp }[] {
    const out: { msg: Uint8Array; attestation: Attestation; node: Timestamp }[] = [];
    const walk = (t: Timestamp) => {
      for (const a of t.attestations) out.push({ msg: t.msg, attestation: a, node: t });
      for (const { stamp } of t.ops.values()) walk(stamp);
    };
    walk(this);
    return out;
  }

  isEmpty(): boolean {
    return this.attestations.length === 0 && this.ops.size === 0;
  }

  serialize(w: Writer): void {
    if (this.isEmpty()) throw new OtsFormatError('Cannot serialize an empty timestamp');
    const atts = [...this.attestations].sort(compareAttestations);
    const ops = [...this.ops.values()].sort((a, b) => compareOps(a.op, b.op));
    if (atts.length > 1) {
      for (const a of atts.slice(0, -1)) {
        w.byte(0xff).byte(0x00);
        writeAttestation(w, a);
      }
    }
    if (ops.length === 0) {
      w.byte(0x00);
      writeAttestation(w, atts[atts.length - 1]!);
      return;
    }
    if (atts.length > 0) {
      w.byte(0xff).byte(0x00);
      writeAttestation(w, atts[atts.length - 1]!);
    }
    for (const { op, stamp } of ops.slice(0, -1)) {
      w.byte(0xff);
      writeOp(w, op);
      stamp.serialize(w);
    }
    const last = ops[ops.length - 1]!;
    writeOp(w, last.op);
    last.stamp.serialize(w);
  }

  toBytes(): Uint8Array {
    const w = new Writer();
    this.serialize(w);
    return w.finish();
  }

  static deserialize(r: Reader, msg: Uint8Array, depth = RECURSION_LIMIT): Timestamp {
    if (depth <= 0) throw new OtsFormatError('Proof nested too deeply');
    const t = new Timestamp(msg);
    const handle = (tag: number) => {
      if (tag === 0x00) {
        t.addAttestation(readAttestation(r));
      } else {
        const op = readOpFromTag(r, tag);
        const child = Timestamp.deserialize(r, applyOp(op, msg), depth - 1);
        const existing = t.ops.get(opKey(op));
        if (existing) existing.stamp.merge(child);
        else t.ops.set(opKey(op), { op, stamp: child });
      }
    };
    let tag = r.byte();
    while (tag === 0xff) {
      handle(r.byte());
      tag = r.byte();
    }
    handle(tag);
    return t;
  }

  static fromBytes(bytes: Uint8Array, msg: Uint8Array): Timestamp {
    const r = new Reader(bytes);
    const t = Timestamp.deserialize(r, msg);
    if (!r.atEnd()) throw new OtsFormatError('Trailing bytes after timestamp');
    return t;
  }

  /** Human-readable tree, similar to `ots info`. */
  describe(indent = ''): string {
    const lines: string[] = [];
    for (const a of [...this.attestations].sort(compareAttestations)) lines.push(`${indent}verify ${attestationToString(a)}`);
    const ops = [...this.ops.values()].sort((a, b) => compareOps(a.op, b.op));
    const fork = ops.length > 1;
    for (const { op, stamp } of ops) {
      lines.push(`${indent}${fork ? '-> ' : ''}${opToString(op)}`);
      const sub = stamp.describe(fork ? `${indent}    ` : indent);
      if (sub) lines.push(sub);
    }
    return lines.join('\n');
  }
}

/** "\x00OpenTimestamps\x00\x00Proof\x00" followed by 8 magic bytes. */
export const HEADER_MAGIC = hexToBytes('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294');
const MAJOR_VERSION = 1;

/** A complete .ots file: the hash of the stamped file plus its proof tree. */
export class DetachedTimestampFile {
  constructor(
    readonly hashOp: OpName,
    readonly timestamp: Timestamp,
  ) {
    if (DIGEST_LENGTH[hashOp] === undefined) throw new OtsFormatError(`Not a hash operation: ${hashOp}`);
  }

  get fileDigest(): Uint8Array {
    return this.timestamp.msg;
  }

  static fromDigest(digest: Uint8Array, hashOp: OpName = 'sha256'): DetachedTimestampFile {
    if (digest.length !== DIGEST_LENGTH[hashOp]) throw new OtsFormatError('Digest length does not match hash operation');
    return new DetachedTimestampFile(hashOp, new Timestamp(Uint8Array.from(digest)));
  }

  toBytes(): Uint8Array {
    const w = new Writer();
    w.bytes(HEADER_MAGIC).varuint(MAJOR_VERSION);
    writeOp(w, { name: this.hashOp });
    w.bytes(this.timestamp.msg);
    this.timestamp.serialize(w);
    return w.finish();
  }

  static fromBytes(bytes: Uint8Array): DetachedTimestampFile {
    const r = new Reader(bytes);
    const magic = r.bytes(HEADER_MAGIC.length);
    if (!equalBytes(magic, HEADER_MAGIC)) throw new OtsFormatError('Not an OpenTimestamps proof file');
    const version = r.varuint();
    if (version !== MAJOR_VERSION) throw new OtsFormatError(`Unsupported proof version ${version}`);
    const op = readOpFromTag(r, r.byte());
    const len = DIGEST_LENGTH[op.name];
    if (len === undefined) throw new OtsFormatError('Proof does not start with a hash operation');
    const digest = Uint8Array.from(r.bytes(len));
    const ts = Timestamp.deserialize(r, digest);
    if (!r.atEnd()) throw new OtsFormatError('Trailing bytes after proof');
    return new DetachedTimestampFile(op.name, ts);
  }

  describe(): string {
    return `File ${this.hashOp} hash: ${bytesToHex(this.fileDigest)}\nTimestamp:\n${this.timestamp.describe()}`;
  }
}
